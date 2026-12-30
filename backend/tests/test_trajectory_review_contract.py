"""Exact authenticated route with mocked non-synthetic provider; no real user input."""
import asyncio, importlib.util, json, sys, types
from pathlib import Path
from unittest.mock import AsyncMock, patch
from fastapi import FastAPI, Header, HTTPException
import httpx

async def exercise():
    auth=types.ModuleType("core.auth")
    def user(authorization:str=Header(default="")):
        if authorization!="Bearer fixture":raise HTTPException(401)
        return {"id":"fixture"}
    auth.get_current_user=user
    limiter=types.ModuleType("rate_limiter");limiter.rate_limiter=types.SimpleNamespace(check_rate_limit=AsyncMock())
    ai=types.ModuleType("ai_service");ai.generate_stream=AsyncMock()
    provider=types.ModuleType("providers");call=AsyncMock()
    provider.provider_manager=types.SimpleNamespace(generate_text_background=call)
    with patch.dict(sys.modules,{"core.auth":auth,"rate_limiter":limiter,"ai_service":ai,"providers":provider}):
        spec=importlib.util.spec_from_file_location("trajectory_routes",Path(__file__).resolve().parents[1]/"routers/agents.py")
        mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);mod.TRAJECTORY_TIMEOUT=.05;mod.WAR_ROOM_TIMEOUT=.05
        app=FastAPI();app.include_router(mod.router,prefix="/api")
        ids=list(mod.TRAJECTORY_IDS)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as cli:
            review="/api/ai/trajectory-review";follow="/api/ai/trajectory-followup";h={"Authorization":"Bearer fixture"}
            assert (await cli.post(review,json={"input":"Example"})).status_code==401 and not call.called
            captured=[]
            async def complete(prompt,system,**kw):
                data=json.loads(prompt);captured.append((data,system,kw))
                return json.dumps({"schema":1,"sections":[{"id":key,"text":key+" conditional view: "+data["self_assessment"]} for key in ids]})
            call.side_effect=complete
            for situation in ("Study Spanish twice a week to read novels","Practise piano on Saturdays and aim to play one piece","Spend weekends organising a neighbourhood seed swap"):
                res=await cli.post(review,json={"input":situation},headers=h)
                assert res.status_code==200 and res.headers["cache-control"]=="no-store"
                rows=res.json()["sections"]
                assert [r["id"] for r in rows]==ids and all(r["status"]=="analysis" and situation in r["text"] for r in rows)
                payload,system,kw=captured[-1];assert payload["self_assessment"]==situation and payload["instruction"]==system
                assert "1-, 3-" in system and "5-year scenarios" in system and "unverified self-report" in system and "No tools" in system
                assert kw=={"max_tokens":2200,"allow_synthetic":False}
            assert len(captured)==3
            call.side_effect=None
            call.return_value=json.dumps({"schema":1,"sections":[{"id":"reported","text":"First interpretation"},
                {"id":"year1","text":"first INTERPRETATION "},{"id":"year3","text":None},
                {"id":"year5","text":7},{"id":"gap","text":"Goal differs"},{"id":"delta","text":"1\n2\n3\n4\n5\n6"}]})
            rows=(await cli.post(review,json={"input":"Review a garden plan"},headers=h)).json()["sections"]
            assert [r["status"] for r in rows]==["analysis","unavailable","duplicate","unavailable","invalid","analysis","invalid","unavailable"]
            for raw in ("not-json","{}","[]",'{"schema":true,"sections":[]}',json.dumps({"schema":1,"sections":[{"id":"bad","text":"x"}]}),
                json.dumps({"schema":1,"sections":[{"id":"reported","text":"x"}]*2}),json.dumps({"schema":1,"sections":[],"extra":True}),"x"*24001):
                call.return_value=raw
                rows=(await cli.post(review,json={"input":"Test"},headers=h)).json()["sections"]
                assert all(r["status"]=="invalid" and r["text"] is None for r in rows)
            call.return_value=None
            assert all(r["status"]=="unavailable" for r in (await cli.post(review,json={"input":"Test"},headers=h)).json()["sections"])
            call.side_effect=RuntimeError("private provider detail")
            res=await cli.post(review,json={"input":"Test"},headers=h)
            assert "private provider detail" not in res.text and all(r["status"]=="failed" for r in res.json()["sections"])
            cancelled=[]
            async def slow(*args,**kwargs):
                try:await asyncio.sleep(.2)
                except asyncio.CancelledError:cancelled.append(True);raise
            call.side_effect=slow
            rows=(await cli.post(review,json={"input":"Test"},headers=h)).json()["sections"]
            assert all(r["status"]=="timeout" for r in rows) and cancelled==[True]
            async def answer(prompt,system,**kw):
                data=json.loads(prompt);captured.append((data,system,kw))
                return json.dumps({"id":"followup","text":"Consider the weekly review."})
            call.side_effect=answer
            body={"input":"Practise a language","question":"What if weekends are busy?","sections":[{"id":"gap","text":"Time is limited"}],"previous":[{"question":"Earlier?","answer":"Try a small step."}]}
            assert (await cli.post(follow,json=body)).status_code==401
            res=await cli.post(follow,json=body,headers=h)
            assert res.json()["status"]=="analysis" and res.headers["cache-control"]=="no-store"
            data,system,kw=captured[-1];assert data["missing"]==[i for i in ids if i!="gap"] and data["sections"]==body["sections"] and data["previous"]==body["previous"]
            assert kw=={"max_tokens":900,"allow_synthetic":False}
            n=call.call_count
            for invalid in ({"input":" "},{"input":"a"*5001}):assert (await cli.post(review,json=invalid,headers=h)).status_code==422
            for bad in ({**body,"question":" "},{**body,"question":"x"*2001},{**body,"sections":[]},{**body,"sections":body["sections"]*2},{**body,"sections":[{"id":"fake","text":"x"}]},{**body,"sections":[{"id":"gap","text":" "}]},{**body,"previous":body["previous"]*3}):
                assert (await cli.post(follow,json=bad,headers=h)).status_code==422
            assert call.call_count==n
    print("PASS: three distinct self-reports, one bounded provider call each; partial/duplicate/invalid/no-result/error/timeout with actual cancellation, eight malformed outputs, nine input guards, auth/no-store and scoped follow-up. No production provider or records.")
if __name__=="__main__":asyncio.run(exercise())
