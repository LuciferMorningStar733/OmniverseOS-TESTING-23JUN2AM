"""Exact authenticated router and direct provider DTOs, offline mock transport only."""
import asyncio
import importlib.util
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from fastapi import FastAPI, Header, HTTPException
import httpx

route_path=Path(__file__).resolve().parents[1]/"routers"/"model_faceoff.py"
spec=importlib.util.spec_from_file_location("model_faceoff_contract",route_path)
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
MODELS={"gemini":"gemini-2.5-flash","deepseek":"deepseek-chat","groq":"openai/gpt-oss-20b","cerebras":"llama-3.3-70b"}
URLS={"deepseek":"https://api.deepseek.com/chat/completions","groq":"https://api.groq.com/openai/v1/chat/completions","cerebras":"https://api.cerebras.ai/v1/chat/completions"}
def user(authorization:str=Header(default="")):
    if authorization!="Bearer fixture":raise HTTPException(401)
    return {"id":"local-fixture"}

async def exercise():
    enabled=set(MODELS);cooldown=set();tasks={}
    calls=[]
    class Manager:
        _deepseek_key="fake-D";_groq_key="fake-G";_cerebras_key="fake-C"
        def init(self):pass
        def _has_key(self,p):return p in enabled
        async def generate_once(self,*a,**k):raise AssertionError("generic fallback invoked")
        async def generate_text_background(self,*a,**k):raise AssertionError("generic fallback invoked")
    m=Manager()
    m.health={p:SimpleNamespace(is_available=lambda p=p:p not in cooldown) for p in MODELS}
    async def gemini(**kwargs):
        calls.append(("gemini",kwargs))
        action=tasks.get("gemini")
        if action=="timeout":await asyncio.sleep(.15)
        if action=="failure":raise RuntimeError("secret detail fixture")
        return SimpleNamespace(text="Google answer "+kwargs["contents"],model_version="gemini-2.5-flash-reported",
            usage_metadata=SimpleNamespace(prompt_token_count=11,candidates_token_count=7),
            candidates=[SimpleNamespace(finish_reason=SimpleNamespace(value="MAX_TOKENS" if action=="partial" else "STOP"))])
    m._gemini_client=SimpleNamespace(aio=SimpleNamespace(models=SimpleNamespace(generate_content=gemini)))
    class FakeHTTP:
        async def post(self,url,headers,json):
            p=next(p for p,u in URLS.items() if u==url);calls.append((p,{"url":url,"headers":headers,"json":json}))
            action=tasks.get(p)
            if action=="timeout":await asyncio.sleep(.15)
            if action=="failure":raise RuntimeError("secret detail fixture")
            answer="  " if action=="empty" else p+" answer "+json["messages"][1]["content"]
            data={"choices":[{"message":{"content":answer},"finish_reason":"length" if action=="partial" else "stop"}],
                "model":MODELS[p]+"-reported","usage":{"prompt_tokens":13,"completion_tokens":5}}
            if action=="missing_metadata":data.pop("model");data.pop("usage")
            if action=="malformed":data["choices"]=[]
            if action=="bad_metadata":data["model"]="model\nprivate";data["usage"]={"prompt_tokens":True,"completion_tokens":-9}
            if action=="oversized":data["choices"][0]["message"]["content"]="x"*12001
            return SimpleNamespace(raise_for_status=lambda:None,json=lambda:data)
    rate=AsyncMock();app=FastAPI()
    app.include_router(mod.create_faceoff_router(m,MODELS,lambda:FakeHTTP(),lambda **k:k,user,rate,timeout_s=.075),prefix="/api")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as cli:
        route="/api/ai/faceoff";hdr={"Authorization":"Bearer fixture"}
        assert (await cli.post(route,json={"prompt":"fixture"})).status_code==401
        assert not calls
        for prompt in ("Compare two bakery signs","Why 0.1 + 0.2 differs from 0.3","Compare local transport routes"):
            calls.clear();r=await cli.post(route,json={"prompt":prompt},headers=hdr)
            assert r.status_code==200 and r.headers["cache-control"]=="no-store";data=r.json()
            assert data["schema"]==1 and len(data["results"])==4
            assert {p for p,_ in calls}==set(MODELS) and len(calls)==4
            for row in data["results"]:
                p=row["provider"];assert row["status"]=="responded" and prompt in row["text"]
                assert row["requested_model"]==MODELS[p] and row["reported_model"].endswith("-reported")
                assert type(row["elapsed_ms"]) is int and row["elapsed_ms"]>=0
                assert row["prompt_tokens"] in (11,13) and row["output_tokens"] in (7,5)
            for p,v in calls:
                if p=="gemini":assert v["model"]==MODELS[p] and v["contents"]==prompt and v["config"]["max_output_tokens"]==600
                else:
                    assert v["url"]==URLS[p] and v["json"]["model"]==MODELS[p] and v["json"]["messages"][1]["content"]==prompt
                    assert v["json"]["max_tokens"]==600 and v["json"]["stream"] is False
            assert "fake-" not in r.text
        assert rate.call_args.args==("faceoff:local-fixture",)
        def by_provider(r):return {x["provider"]:x for x in r.json()["results"]}
        tasks.update(gemini="partial",groq="empty",cerebras="timeout",deepseek="failure")
        r=await cli.post(route,json={"prompt":"Compare service plans"},headers=hdr);by=by_provider(r)
        assert [by[p]["status"] for p in MODELS]==["partial","failed","empty","timeout"]
        assert by["gemini"]["text"] and by["gemini"]["finish_reason"]=="MAX_TOKENS"
        assert all(by[p]["text"] is None and by[p]["elapsed_ms"] is None for p in ("groq","cerebras","deepseek"))
        assert "secret detail fixture" not in r.text
        tasks.clear();calls.clear();enabled.remove("gemini");cooldown.add("groq")
        r=await cli.post(route,json={"prompt":"Compare commute options"},headers=hdr);by=by_provider(r)
        assert by["gemini"]["status"]=="not_configured" and by["groq"]["status"]=="cooldown"
        assert {p for p,_ in calls}=={"deepseek","cerebras"}
        enabled.add("gemini");cooldown.clear();tasks.update(groq="missing_metadata",deepseek="bad_metadata",cerebras="malformed")
        r=await cli.post(route,json={"prompt":"Compare bicycle colours"},headers=hdr);by=by_provider(r)
        for p in ("groq","deepseek"):
            assert by[p]["status"]=="responded" and by[p]["reported_model"] is None
            assert by[p]["prompt_tokens"] is None and by[p]["output_tokens"] is None
        assert by["cerebras"]["status"]=="failed"
        tasks.clear();tasks["deepseek"]="oversized"
        r=await cli.post(route,json={"prompt":"Compare file formats"},headers=hdr)
        assert by_provider(r)["deepseek"]["status"]=="empty"
        before=len(calls)
        for body in ({"prompt":""},{"prompt":"    "},{"prompt":"x"*4001},{"prompt":"test","system":"x"*2001}):
            assert (await cli.post(route,json=body,headers=hdr)).status_code==422
        assert len(calls)==before
        enabled.clear();calls.clear()
        r=await cli.post(route,json={"prompt":"No configured providers"},headers=hdr)
        assert all(row["status"]=="not_configured" and row["text"] is None for row in r.json()["results"])
        assert not calls
    print("PASS: 3 distinct four-provider comparisons (12 exact dispatches), explicit failure/partial/timeout, key and cooldown gates, malformed/missing metadata, oversized response, auth/input bounds and zero-provider case; mocked ASGI transport only.")

def test_model_faceoff_contract():
    asyncio.run(exercise())
if __name__=="__main__":
    test_model_faceoff_contract()
