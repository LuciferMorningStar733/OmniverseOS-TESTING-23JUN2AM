"""Private channel notes and explicit, single-provider assistant requests.
No Discord integration, fabricated members, synthetic fallback or implicit history sharing.
"""
import asyncio
import uuid
from datetime import datetime, timezone
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, field_validator
from pymongo.errors import DuplicateKeyError

CHANNELS = {
    "omni-general": "General", "omni-ai-talk": "AI talk", "omni-design": "Design",
    "cyber-lobby": "Lobby", "cyber-synthwave": "Media", "cyber-memes": "Ideas",
    "code-js": "JavaScript", "code-python": "Python", "code-rust": "Rust",
}
PROVIDERS = ("gemini", "deepseek", "groq", "cerebras")
PAGE, MAX_OFFSET = 50, 2000
STATES = ("pending", "responded", "partial", "not_configured", "cooldown", "timeout", "failed", "empty")
SYSTEM = ("You are Cortex, an assistant replying to one explicit private workspace question. "
          "Be concise and honest. Do not claim other users, Discord, web lookup, tool actions, or facts not supplied.")

class Note(BaseModel):
    model_config = {"extra": "forbid", "strict": True}
    operation_id: uuid.UUID = Field(strict=False)
    text: str = Field(min_length=1, max_length=2000)

    @field_validator("text")
    @classmethod
    def readable(cls, value):
        if value != value.strip() or any(ord(c)<32 and c not in "\n\t" for c in value):
            raise ValueError("Use readable, trimmed text")
        try:value.encode("utf-8")
        except UnicodeError:raise ValueError("Invalid text")
        return value

class Ask(Note):
    provider: Literal["gemini", "deepseek", "groq", "cerebras"]

def valid_uuid(v):
    try:return isinstance(v,str) and str(uuid.UUID(v))==v
    except (ValueError,TypeError):return False

def bounded(v,limit):
    if not isinstance(v,str) or not v.strip() or len(v)>limit:return False
    try:v.encode("utf-8");return True
    except UnicodeError:return False

def model_name(v):
    return v if bounded(v,160) and all(c.isascii() and (c.isalnum() or c in "-_./:") for c in v) else None

def timestamp(v):
    try:return isinstance(v,str) and len(v)<=64 and datetime.fromisoformat(v).tzinfo is not None
    except (ValueError,TypeError):return False

def entry(row):
    if not row or row.get("deleted") is True:return None
    ident,op,ch,kind,state=(row.get(k) for k in ("id","operation_id","channel","kind","state"))
    text,answer,provider,requested=(row.get(k) for k in ("text","answer","provider","requested_model"))
    if not valid_uuid(ident) or row.get("_id")!=ident or not valid_uuid(op) or not isinstance(ch,str) or ch not in CHANNELS or not bounded(text,2000) or text!=text.strip() or any(ord(c)<32 and c not in "\n\t" for c in text) or not timestamp(row.get("created_at")):return None
    if kind=="note":
        if state!="saved" or any(v is not None for v in (answer,provider,requested)):return None
    elif kind=="ask":
        if provider not in PROVIDERS or state not in STATES or not model_name(requested):return None
        if state in ("responded","partial"):
            if not bounded(answer,8000):return None
        elif answer is not None:return None
    else:return None
    return {k:row.get(k) for k in ("id","operation_id","channel","kind","text","state","provider","requested_model","answer","created_at")}

def create_channel_completion(manager,models,http_client,gemini_config):
    endpoints={
        "deepseek":("https://api.deepseek.com/chat/completions","_deepseek_key"),
        "groq":("https://api.groq.com/openai/v1/chat/completions","_groq_key"),
        "cerebras":("https://api.cerebras.ai/v1/chat/completions","_cerebras_key"),
    }
    async def complete(provider,text,channel):
        manager.init()
        if not manager._has_key(provider):return {"state":"not_configured"}
        if not manager.health[provider].is_available():return {"state":"cooldown"}
        model=models[provider]
        system=SYSTEM+" Topic: "+CHANNELS[channel]+"."
        if provider=="gemini":
            r=await manager._gemini_client.aio.models.generate_content(model=model,contents=text,
                config=gemini_config(system_instruction=system,max_output_tokens=700))
            answer=getattr(r,"text",None)
            cs=getattr(r,"candidates",None) or []
            reason=getattr(cs[0],"finish_reason",None) if cs else None
            reason=getattr(reason,"value",reason)
        else:
            url,keyattr=endpoints[provider]
            r=await http_client().post(url,headers={"Authorization":"Bearer "+getattr(manager,keyattr),"Content-Type":"application/json"},
                json={"model":model,"messages":[{"role":"system","content":system},{"role":"user","content":text}],"stream":False,"max_tokens":700})
            r.raise_for_status()
            choice=r.json()["choices"][0];answer=choice["message"].get("content");reason=choice.get("finish_reason")
        if not bounded(answer,8000):return {"state":"empty"}
        partial=reason is not None and str(reason).lower() not in ("stop","end_turn")
        return {"state":"partial" if partial else "responded","answer":answer}
    return complete

def create_private_channels_router(db,auth,rate_limit,complete,models,*,persistent,timeout_s=35):
    router=APIRouter(prefix="/private/channels",tags=["private-channels"])
    collection=db["private_channel_entries"]

    def owner(user,response,ch):
        response.headers["Cache-Control"]="no-store"
        uid=user.get("id") if isinstance(user,dict) else None
        if not isinstance(uid,str) or not uid:raise HTTPException(401,"Workspace identity unavailable")
        if ch not in CHANNELS:raise HTTPException(404,"Channel unavailable")
        if not persistent:raise HTTPException(503,"Persistent channel storage unavailable")
        return uid

    def scoped(uid,ch,ident):
        return {"_id":ident,"user_id":uid,"channel":ch}

    def receipt(value):
        if value is None:raise HTTPException(503,"Channel receipt unavailable")
        return {"schema":1,"persistent":True,"entry":value}

    @router.get("/{ch}")
    async def listing(ch:str,response:Response,offset:int=Query(0,ge=0,le=MAX_OFFSET),user=Depends(auth)):
        uid=owner(user,response,ch)
        await rate_limit("channels-read:"+uid,max_per_min=60)
        rows=await collection.find({"user_id":uid,"channel":ch,"deleted":{"$ne":True}},{"user_id":0}).sort([("created_at",-1),("id",1)]).skip(offset).limit(PAGE+1).to_list(PAGE+1)
        values=[entry(r) for r in rows[:PAGE]]
        has_more=len(rows)>PAGE
        return {"schema":1,"persistent":True,"channel":ch,"items":[x for x in values if x],
                "offset":offset,"invalid_count":sum(x is None for x in values),"has_more":has_more,
                "next_offset":offset+PAGE if has_more and offset+PAGE<=MAX_OFFSET else None}

    @router.post("/{ch}/notes")
    async def note(ch:str,req:Note,response:Response,user=Depends(auth)):
        uid=owner(user,response,ch);await rate_limit("channels-note:"+uid,max_per_min=30)
        return await create(uid,ch,req,None)

    @router.post("/{ch}/ask")
    async def ask(ch:str,req:Ask,response:Response,user=Depends(auth)):
        uid=owner(user,response,ch);await rate_limit("channels-ask:"+uid,max_per_min=10)
        if not model_name(models.get(req.provider)):raise HTTPException(503,"Selected provider model unavailable")
        return await create(uid,ch,req,req.provider)

    async def create(uid,ch,req,provider):
        op=str(req.operation_id)
        ident=str(uuid.uuid5(uuid.NAMESPACE_URL,"omniverse-private-channel:"+uid+":"+ch+":"+op))
        q=scoped(uid,ch,ident)
        kind="ask" if provider else "note"
        fields={"id":ident,"operation_id":op,"channel":ch,"kind":kind,"text":req.text,
                "state":"pending" if provider else "saved","provider":provider,
                "requested_model":models[provider] if provider else None,"answer":None,
                "created_at":datetime.now(timezone.utc).isoformat(),"deleted":False}
        inserted=False
        try:
            result=await collection.update_one(q,{"$setOnInsert":{**q,**fields}},upsert=True)
            inserted=result.upserted_id is not None
        except DuplicateKeyError:pass
        except Exception:pass # do not resend an AI request after a lost write acknowledgement
        row=await collection.find_one(q)
        if row and row.get("deleted") is True:raise HTTPException(409,"This operation was removed")
        current=entry(row)
        if current is None:raise HTTPException(503,"Channel save not confirmed")
        if any(current[k]!=fields[k] for k in ("id","operation_id","channel","kind","text","provider","requested_model")):
            raise HTTPException(409,"Operation conflicts with stored entry")
        if not provider or not inserted:return receipt(current)
        # Only the confirmed creator may contact the explicitly selected provider.
        try:
            result=await asyncio.wait_for(complete(provider,req.text,ch),timeout_s)
            state=result.get("state") if isinstance(result,dict) else None
            answer=result.get("answer") if isinstance(result,dict) else None
            if state in ("responded","partial") and bounded(answer,8000):patch={"state":state,"answer":answer}
            elif state in ("not_configured","cooldown","empty","failed","timeout"):patch={"state":state,"answer":None}
            else:patch={"state":"failed","answer":None}
        except asyncio.TimeoutError:patch={"state":"timeout","answer":None}
        except Exception:patch={"state":"failed","answer":None}
        try:await collection.update_one({**q,"state":"pending","deleted":False},{"$set":patch})
        except Exception:pass
        saved=entry(await collection.find_one(q))
        if saved is None:raise HTTPException(409,"Channel entry removed or response unavailable")
        return receipt(saved)

    @router.delete("/{ch}/{ident}")
    async def remove(ch:str,ident:str,response:Response,user=Depends(auth)):
        uid=owner(user,response,ch);await rate_limit("channels-remove:"+uid,max_per_min=30)
        if not valid_uuid(ident):raise HTTPException(404,"Entry unavailable")
        q=scoped(uid,ch,ident);row=await collection.find_one(q)
        if not row:raise HTTPException(404,"Entry unavailable")
        if row.get("deleted") is not True:
            try:
                await collection.update_one(q,{"$set":{"deleted":True},"$unset":{k:"" for k in ("text","answer","provider","requested_model","kind","state","created_at")}})
            except Exception:pass
        saved=await collection.find_one(q)
        if not saved or saved.get("deleted") is not True or any(k in saved for k in ("text","answer","provider","requested_model","kind","state","created_at")):
            raise HTTPException(503,"Removal not confirmed")
        return {"schema":1,"persistent":True,"removed":True,"id":ident,"channel":ch}
    return router
