"""Actual authenticated streaming route; mocked text provider and cancellation only."""
import asyncio, importlib.util, json, sys, types
from pathlib import Path
from unittest.mock import AsyncMock, patch
from fastapi import FastAPI, Header, HTTPException
import httpx
ROLES=["Research","Writer","Scheduler","Planner"]
def decode(text):
    assert all(x.startswith("data: ") for x in text.strip().split("\n\n"))
    rows=[json.loads(x[6:]) for x in text.strip().split("\n\n")]
    assert all(e["schema"]==1 for e in rows)
    assert [e["type"] for e in rows]==["role"]*4+["synthesis","done"]
    assert len({x["role"]["id"] for x in rows[:4]})==4
    return {x["role"]["id"]:x["role"] for x in rows[:4]},rows[4]["result"],rows[-1]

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
        spec=importlib.util.spec_from_file_location("swarm_routes",Path(__file__).resolve().parents[1]/"routers/agents.py")
        mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);mod.SWARM_TIMEOUT=.05
        app=FastAPI();app.include_router(mod.router,prefix="/api")
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as cli:
            route="/api/ai/swarm-plan";h={"Authorization":"Bearer fixture"}
            assert (await cli.post(route,json={"goal":"Test"})).status_code==401 and not call.called
            sent=[]
            async def complete(prompt,system,**kw):
                p=json.loads(prompt);sent.append((p,system,kw));return json.dumps({"id":p["id"],"text":p["id"]+" draft for "+p["goal"]})
            call.side_effect=complete
            for goal in ("Prepare a community bake sale","Plan a library volunteer weekend","Draft an office recycling announcement"):
                sent.clear();res=await cli.post(route,json={"goal":goal},headers=h)
                assert res.status_code==200 and res.headers["cache-control"]=="no-store" and res.headers["content-type"].startswith("text/event-stream")
                roles,synthesis,done=decode(res.text)
                assert set(roles)==set(ROLES) and all(x["status"]=="draft" and goal in x["text"] and type(x["elapsed_ms"]) is int for x in roles.values())
                assert synthesis["status"]=="draft" and done["outcome"]=="complete" and done["available"]==4
                assert len(sent)==5 and len({s for _,s,_ in sent[:4]})==4
                for p,system,kw in sent[:4]:
                    assert p["goal"]==goal and p["instruction"]==system and mod.SWARM_LENSES[p["id"]] in system
                    assert "No tools, browsing" in system and kw=={"max_tokens":600,"allow_synthetic":False}
                p,_,kw=sent[-1];assert p["id"]=="Synthesis" and p["missing"]==[] and [x["id"]for x in p["available"]]==ROLES
                assert kw=={"max_tokens":900,"allow_synthetic":False}
            sent.clear()
            async def partial(prompt,system,**kw):
                p=json.loads(prompt);sent.append(p);i=p["id"]
                if i=="Research":return '{"id":"Research","text":"Check venue capacity."}'
                if i=="Writer":return '{"id":"Writer","text":"Draft an invitation for review."}'
                if i=="Scheduler":await asyncio.sleep(.2)
                if i=="Planner":raise RuntimeError("private provider detail")
                return '{"id":"Synthesis","text":"Review capacity and invitation drafts."}'
            call.side_effect=partial
            res=await cli.post(route,json={"goal":"Plan an event"},headers=h);rows,synthesis,done=decode(res.text)
            assert [rows[i]["status"]for i in ROLES]==["draft","draft","timeout","failed"] and done["outcome"]=="partial" and done["available"]==2
            assert synthesis["status"]=="draft" and sent[-1]["missing"]==["Scheduler","Planner"] and len(sent[-1]["available"])==2
            assert "private provider detail" not in res.text
            async def dup(prompt,system,**kw):
                p=json.loads(prompt);return json.dumps({"id":p["id"],"text":" same draft "})
            call.side_effect=dup;n=call.call_count
            rows,synthesis,done=decode((await cli.post(route,json={"goal":"Test duplicate"},headers=h)).text)
            assert sorted(x["status"]for x in rows.values())==["draft","duplicate","duplicate","duplicate"]
            assert synthesis=={"id":"Synthesis","status":"not_attempted","text":None,"elapsed_ms":None} and done["outcome"]=="partial"
            assert call.call_count-n==4
            for raw in ("","not-json","{}","[]",'{"id":"Research","text":null}','{"id":"Research","text":" "}',json.dumps({"id":"Research","text":"x"*2401})):
                call.side_effect=None;call.return_value=raw;n=call.call_count
                rows,synthesis,done=decode((await cli.post(route,json={"goal":"Test"},headers=h)).text)
                assert done["outcome"]=="unavailable" and done["available"]==0 and synthesis["status"]=="not_attempted" and call.call_count-n==4
            async def synth_fail(prompt,system,**kw):
                p=json.loads(prompt)
                if p["id"]=="Synthesis":return '{"id":"Synthesis","text":null}'
                return json.dumps({"id":p["id"],"text":p["id"]+" draft"})
            call.side_effect=synth_fail
            rows,synthesis,done=decode((await cli.post(route,json={"goal":"Test"},headers=h)).text)
            assert done["outcome"]=="partial" and done["available"]==4 and synthesis["status"]=="unavailable"
            n=call.call_count
            for invalid in ({"goal":" "},{"goal":"x"*5001},{}):
                assert (await cli.post(route,json=invalid,headers=h)).status_code==422
            assert call.call_count==n
        # Exact route generator closed after one role; remaining mocked requests must cancel, no synthesis.
        cancelled=set();started=set();mod.SWARM_TIMEOUT=2
        async def slow(prompt,system,**kw):
            i=json.loads(prompt)["id"];started.add(i)
            if i=="Research":return '{"id":"Research","text":"A draft"}'
            try:await asyncio.sleep(1)
            except asyncio.CancelledError:cancelled.add(i);raise
        call.side_effect=slow
        response=await mod.swarm_plan(mod.SwarmDraftReq(goal="A benign goal"),user={"id":"fixture"})
        iterator=response.body_iterator
        first=await iterator.__anext__();assert '"type": "role"' in first
        await iterator.aclose()
        assert cancelled==set(ROLES)-{"Research"} and started==set(ROLES)
    print("PASS: 3 benign goals/12 role calls plus synthesis; mixed statuses, duplicate/no-result and seven malformed cases, partial synthesis, auth/no-store/input bounds, actual generator close cancels 3 pending mock requests. No live provider.")
if __name__=="__main__":asyncio.run(exercise())
