"""Bounded, explicit per-provider comparisons. No fallback, tools or synthetic answers."""
import asyncio
import time
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

PROVIDERS=("gemini","deepseek","groq","cerebras")
SYSTEM=("You are one independent assistant in a side-by-side comparison. "
        "Answer the user directly, concisely, and honestly, at most 300 words. "
        "Distinguish assumptions and uncertainty; do not claim web access or verification.")

class FaceOffReq(BaseModel):
    prompt: str = Field(min_length=1,max_length=4000)
    system: str = Field(default="",max_length=2000)

def _text(value,limit):
    if not isinstance(value,str) or not value.strip() or len(value)>limit:
        return None
    try:value.encode("utf-8")
    except UnicodeError:return None
    return value

def _tokens(value):
    return value if type(value) is int and 0<=value<=10_000_000 else None

def _model(value):
    text=_text(value,160)
    return text if text and all(c.isascii() and (c.isalnum() or c in "-_./:") for c in text) else None

def _empty(provider,model,status):
    return {"provider":provider,"requested_model":model,"reported_model":None,
            "status":status,"text":None,"elapsed_ms":None,
            "prompt_tokens":None,"output_tokens":None,"finish_reason":None}

def create_faceoff_router(manager, models, http_client, gemini_config, authenticate, rate_limit, timeout_s=30.0):
    router=APIRouter(tags=["model-faceoff"])
    endpoints={
        "deepseek":("https://api.deepseek.com/chat/completions","_deepseek_key"),
        "groq":("https://api.groq.com/openai/v1/chat/completions","_groq_key"),
        "cerebras":("https://api.cerebras.ai/v1/chat/completions","_cerebras_key"),
    }
    async def direct(provider,model,prompt,system):
        if provider=="gemini":
            result=await manager._gemini_client.aio.models.generate_content(
                model=model,contents=prompt,config=gemini_config(system_instruction=system,max_output_tokens=600))
            usage=getattr(result,"usage_metadata",None)
            candidates=getattr(result,"candidates",None) or []
            reason=getattr(candidates[0],"finish_reason",None) if candidates else None
            return {"text":getattr(result,"text",None),"reported_model":getattr(result,"model_version",None),
                    "prompt_tokens":getattr(usage,"prompt_token_count",None),
                    "output_tokens":getattr(usage,"candidates_token_count",None),
                    "finish_reason":getattr(reason,"value",reason)}
        url,keyattr=endpoints[provider]
        headers={"Authorization":"Bearer "+getattr(manager,keyattr),"Content-Type":"application/json"}
        body={"model":model,"messages":[{"role":"system","content":system},{"role":"user","content":prompt}],
              "stream":False,"max_tokens":600}
        response=await http_client().post(url,headers=headers,json=body)
        response.raise_for_status()
        data=response.json()
        choice=data["choices"][0]
        usage=data.get("usage")
        usage=usage if isinstance(usage,dict) else {}
        return {"text":choice["message"].get("content"),"reported_model":data.get("model"),
                "prompt_tokens":usage.get("prompt_tokens"),"output_tokens":usage.get("completion_tokens"),
                "finish_reason":choice.get("finish_reason")}

    async def one(provider,prompt,system):
        model=models[provider]
        try:
            manager.init()
            if not manager._has_key(provider):
                return _empty(provider,model,"not_configured")
            if not manager.health[provider].is_available():
                return _empty(provider,model,"cooldown")
            start=time.monotonic()
            result=await asyncio.wait_for(direct(provider,model,prompt,system),timeout=timeout_s)
            elapsed=max(0,round((time.monotonic()-start)*1000))
            text=_text(result.get("text"),12000)
            if text is None:
                return _empty(provider,model,"empty")
            reason=result.get("finish_reason")
            # Do not surface arbitrary provider error strings or unbounded metadata.
            reason=_model(reason)
            partial=reason is not None and reason.lower() not in {"stop","end_turn"}
            return {"provider":provider,"requested_model":model,"reported_model":_model(result.get("reported_model")),
                    "status":"partial" if partial else "responded","text":text,"elapsed_ms":elapsed,
                    "prompt_tokens":_tokens(result.get("prompt_tokens")),"output_tokens":_tokens(result.get("output_tokens")),
                    "finish_reason":reason}
        except asyncio.TimeoutError:
            return _empty(provider,model,"timeout")
        except Exception:
            # No exception details, provider key or user prompt is returned.
            return _empty(provider,model,"failed")

    @router.post("/ai/faceoff")
    async def faceoff(req:FaceOffReq,response:Response,user=Depends(authenticate)):
        response.headers["Cache-Control"]="no-store"
        prompt=req.prompt.strip()
        if not prompt:raise HTTPException(422,"Enter a prompt")
        await rate_limit(f"faceoff:{user['id']}",max_per_min=15)
        system=req.system.strip() or SYSTEM
        # Fixed provider list; no user-controlled URLs, model routes, history or tool calls.
        results=await asyncio.gather(*(one(provider,prompt,system) for provider in PROVIDERS))
        return {"schema":1,"results":results}
    return router
