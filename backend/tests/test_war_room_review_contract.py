"""Actual FastAPI routes with a fully mocked provider; no external actions or networks."""
import asyncio, importlib.util, json, sys, types
from pathlib import Path
from unittest.mock import AsyncMock, patch
from fastapi import FastAPI, Header, HTTPException
import httpx
ROLES=("investor","customer","competitor","critic","journalist")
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
        spec=importlib.util.spec_from_file_location("war_room_routes",Path(__file__).resolve().parents[1]/"routers/agents.py")
        mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);mod.WAR_ROOM_TIMEOUT=.05
        app=FastAPI();app.include_router(mod.router,prefix="/api")
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as cli:
            r="/api/ai/war-room-review";f="/api/ai/war-room-followup";h={"Authorization":"Bearer fixture"}
            assert (await cli.post(r,json={"situation":"Test"})).status_code==401 and not call.called
            sent=[]
            async def complete(prompt,system,**kw):
                payload=json.loads(prompt);sent.append((payload,system,kw))
                role=payload["id"]
                return json.dumps({"id":role,"text":role+" perspective on "+payload["situation"]})
            call.side_effect=complete
            for situation in ("Set up a weekend bakery stall","Choose a community library checkout scheme","Select a quieter study space"):
                sent.clear();res=await cli.post(r,json={"situation":situation},headers=h)
                assert res.status_code==200 and res.headers["cache-control"]=="no-store"
                rows=res.json()["perspectives"];assert res.json()["schema"]==1
                assert [x["id"] for x in rows]==list(ROLES) and all(x["status"]=="analysis" and situation in x["text"] for x in rows)
                assert len(sent)==5 and len({x[1] for x in sent})==5
                for payload,system,kw in sent:
                    assert payload["instruction"]==system and mod.WAR_ROOM_LENSES[payload["id"]] in system
                    assert payload["situation"]==situation and "No tools" in system and kw=={"max_tokens":600,"allow_synthetic":False}
            async def partial(prompt,system,**kw):
                role=json.loads(prompt)["id"]
                if role=="investor":return '{"id":"investor","text":"Review affordability."}'
                if role=="customer":return '{"id":"customer","text":null}'
                if role=="competitor":raise RuntimeError("private provider detail")
                if role=="critic":await asyncio.sleep(.2)
                return '{"id":"other","text":"wrong role"}'
            call.side_effect=partial
            res=await cli.post(r,json={"situation":"Plan a small event"},headers=h)
            rows=res.json()["perspectives"];assert [x["status"] for x in rows]==["analysis","unavailable","failed","timeout","invalid"]
            assert all(x["text"] is None for x in rows[1:]) and "private provider detail" not in res.text
            async def duplicate(prompt,system,**kw):
                role=json.loads(prompt)["id"]
                return json.dumps({"id":role,"text":"Identical response." if role=="investor" else " identical RESPONSE. "})
            call.side_effect=duplicate
            rows=(await cli.post(r,json={"situation":"Compare two layouts"},headers=h)).json()["perspectives"]
            assert [x["status"] for x in rows]==["analysis","duplicate","duplicate","duplicate","duplicate"]
            for raw in ("","not-json","{}","[]",'{"id":"investor"}','{"id":"investor","text":" "}',json.dumps({"id":"investor","text":"a"*2401})):
                call.side_effect=None;call.return_value=raw
                rows=(await cli.post(r,json={"situation":"Test"},headers=h)).json()["perspectives"]
                assert all(x["status"]!="analysis" for x in rows)
            sent.clear();call.side_effect=complete
            body={"situation":"Plan a workshop","question":"Start with a small group?","perspectives":[{"id":"critic","text":"Measure setup effort"}],"previous":[{"question":"Prior question","answer":"Prior answer"}]}
            assert (await cli.post(f,json=body)).status_code==401
            res=await cli.post(f,json=body,headers=h)
            assert res.json()["status"]=="analysis" and res.headers["cache-control"]=="no-store"
            payload,system,kw=sent[-1];assert payload["missing"]==[x for x in ROLES if x!="critic"] and payload["perspectives"]==body["perspectives"] and payload["previous"]==body["previous"]
            assert payload["question"]==body["question"] and kw=={"max_tokens":900,"allow_synthetic":False}
            n=call.call_count
            for bad in ({"situation":" "},{"situation":"x"*5001}):assert (await cli.post(r,json=bad,headers=h)).status_code==422
            for bad in ({**body,"question":" "},{**body,"question":"x"*2001},{**body,"perspectives":[]},{**body,"perspectives":[{"id":"other","text":"x"}]},
                {**body,"perspectives":body["perspectives"]*2},{**body,"perspectives":[{"id":"critic","text":" "}]},{**body,"previous":body["previous"]*3}):
                assert (await cli.post(f,json=bad,headers=h)).status_code==422,bad
            assert call.call_count==n
            call.side_effect=None;call.return_value='{"id":"followup","text":null}'
            assert (await cli.post(f,json=body,headers=h)).json()=={"schema":1,"id":"followup","status":"unavailable","text":None}
    print("PASS: three distinct situations/15 role dispatches, five mixed statuses, duplicate and seven malformed reply cases, scoped follow-up and missing roles, no-store/auth, nine input guards, no live provider.")
if __name__=="__main__":asyncio.run(exercise())
