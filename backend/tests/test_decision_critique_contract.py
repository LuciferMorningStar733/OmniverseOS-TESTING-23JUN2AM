"""Actual authenticated route, mocked text provider. No external calls."""
import asyncio, importlib.util, json, sys, types
from pathlib import Path
from unittest.mock import AsyncMock, patch
from fastapi import FastAPI, Header, HTTPException
import httpx
async def exercise():
    auth=types.ModuleType("core.auth")
    def user(authorization:str=Header(default="")):
        if authorization!="Bearer fixture": raise HTTPException(401)
        return {"id":"fixture"}
    auth.get_current_user=user
    limiter=types.ModuleType("rate_limiter")
    limiter.rate_limiter=types.SimpleNamespace(check_rate_limit=AsyncMock())
    ai=types.ModuleType("ai_service");ai.generate_stream=AsyncMock()
    provider=types.ModuleType("providers");call=AsyncMock()
    provider.provider_manager=types.SimpleNamespace(generate_text_background=call)
    with patch.dict(sys.modules,{"core.auth":auth,"rate_limiter":limiter,"ai_service":ai,"providers":provider}):
        spec=importlib.util.spec_from_file_location("decision_routes",Path(__file__).resolve().parents[1]/"routers/agents.py")
        mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
        app=FastAPI();app.include_router(mod.router,prefix="/api")
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as cli:
            r="/api/ai/decision-critique";h={"Authorization":"Bearer fixture"}
            assert (await cli.post(r,json={"idea":"Test","phase":"critique"})).status_code==401 and not call.called
            for idea,critique,strength in [
                ("Weekend bakery stall","Weather may affect demand.","Preorders may reduce waste."),
                ("Part-time evening class","Travel time could conflict.","Recorded lessons could help."),
                ("Buy used desk","Check condition before buying.","A return policy may reduce risk.")]:
                call.return_value=json.dumps({"phase":"critique","text":critique})
                res=await cli.post(r,json={"idea":idea,"phase":"critique"},headers=h)
                assert res.headers["cache-control"]=="no-store" and res.json()=={"schema":1,"phase":"critique","status":"analysis","text":critique}
                sent=json.loads(call.call_args.args[0]);assert sent["idea"]==idea and sent["prior_critique"] is None
                assert call.call_args.kwargs=={"max_tokens":2000,"allow_synthetic":False}
                assert "uncertainty" in sent["instruction"] and "No external actions" in sent["instruction"]
                call.return_value=json.dumps({"phase":"survive","text":strength})
                res=await cli.post(r,json={"idea":idea,"phase":"survive","critique":critique},headers=h)
                assert res.json()["text"]==strength and json.loads(call.call_args.args[0])["prior_critique"]==critique
            call.return_value=json.dumps({"phase":"followup","text":"Measure demand first."})
            res=await cli.post(r,json={"idea":"What if we start small?","phase":"followup","critique":"Previous decision and critique"},headers=h)
            assert res.json()["text"]=="Measure demand first."
            for raw in ("", "{}", "not JSON", '{"phase":"survive","text":"wrong phase"}', '{"phase":"critique","text":null}', '{"phase":"critique","text":" "}',json.dumps({"phase":"critique","text":"x"*10001})):
                call.return_value=raw
                res=await cli.post(r,json={"idea":"Test","phase":"critique"},headers=h)
                assert res.json()=={"schema":1,"phase":"critique","status":"unavailable","text":None}
            call.side_effect=RuntimeError("private provider detail")
            res=await cli.post(r,json={"idea":"Test","phase":"critique"},headers=h)
            assert res.json()["status"]=="unavailable" and "private provider detail" not in res.text
            n=call.call_count
            for body in ({"idea":" ","phase":"critique"},{"idea":"x"*5001,"phase":"critique"},{"idea":"Test","phase":"other"},{"idea":"Test","phase":"survive"},{"idea":"Test","phase":"followup","critique":" "},{"idea":"Test","phase":"critique","critique":"unexpected"},{"idea":"Test","phase":"survive","critique":"x"*10001}):
                assert (await cli.post(r,json=body,headers=h)).status_code==422
            assert call.call_count==n
    print("PASS: auth, three contextual critique/survival pairs, follow-up, seven malformed/empty responses, provider error, seven validation guards; offline mocked API.")
if __name__=="__main__":asyncio.run(exercise())
