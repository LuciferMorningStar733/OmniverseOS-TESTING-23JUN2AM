"""Exact route contract against isolated synthetic records; no external calls."""
import asyncio
import importlib.util
from pathlib import Path
from unittest.mock import AsyncMock
import httpx
import mongomock
from fastapi import FastAPI, Header, HTTPException

spec = importlib.util.spec_from_file_location("system_health_contract", Path(__file__).resolve().parents[1]/"core/system_health.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class Collection:
    def __init__(self, collection):
        self.collection, self.calls, self.fail, self.bad = collection, [], False, False
    async def count_documents(self, query, maxTimeMS):
        assert set(query)=={"user_id"} and maxTimeMS==1500
        self.calls.append(query)
        if self.fail: raise RuntimeError("PRIVATE_DATABASE_ERROR")
        if self.bad: return True
        return self.collection.count_documents(query)

class Database:
    def __init__(self):
        raw=mongomock.MongoClient().fixture
        self.collections={k:Collection(raw[k]) for k in ("notes","tasks","cortex_memories","memories")}
        self.pings=0;self.ping_result={"ok":1};self.fail=False
        raw.notes.insert_many([{"user_id":"a","body":"PRIVATE_A"},{"user_id":"a"},{"user_id":"b","body":"PRIVATE_B"}])
        raw.tasks.insert_many([{"user_id":"a"},{"user_id":"b"},{"user_id":"b"},{"user_id":"b"}])
        raw.cortex_memories.insert_one({"user_id":"a","body":"PRIVATE_A"})
        raw.memories.insert_many([{"user_id":"a"} for _ in range(9)])
    def __getitem__(self,key): return self.collections[key]
    async def command(self,value):
        assert value=="ping";self.pings+=1
        if self.fail:raise RuntimeError("PRIVATE_DATABASE_ERROR")
        return self.ping_result

async def auth(x_fixture_user:str=Header(default="")):
    if not x_fixture_user:raise HTTPException(401,"Missing fixture identity")
    return {} if x_fixture_user=="invalid" else {"id":x_fixture_user}

def client_for(db,limiter,environment,mock=False):
    app=FastAPI()
    app.include_router(module.create_system_health_router(db,auth,limiter,lambda:"2026-12-30T12:00:00Z",is_mock=mock,is_production=not mock,limiter_type="Memory",environ=environment),prefix="/api")
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture")

async def exercise():
    db=Database();limiter=AsyncMock();environment={"GEMINI_API_KEY":"fixture-secret-never-returned","GROQ_API_KEY":"   ","VERCEL_GIT_COMMIT_SHA":"a"*40,"RENDER_GIT_COMMIT":"invalid"}
    detail="/api/system/workspace-health";public="/api/system/health"
    async with client_for(db,limiter,environment) as client:
        response=await client.get(public)
        assert response.status_code==200 and response.headers["cache-control"]=="no-store"
        assert response.json()=={"status":"healthy","timestamp":"2026-12-30T12:00:00Z","database":{"status":"connected"}}
        assert db.pings==1 and all(not c.calls for c in db.collections.values())
        assert (await client.get(detail)).status_code==401
        assert (await client.get(detail,headers={"x-fixture-user":"invalid"})).status_code==401
        assert db.pings==1;limiter.assert_not_awaited()
        for uid,want in [("a",{"notes":2,"tasks":1,"memories":1}),("b",{"notes":1,"tasks":3,"memories":0}),("empty",{"notes":0,"tasks":0,"memories":0})]:
            response=await client.get(detail,headers={"x-fixture-user":uid});d=response.json()
            assert response.status_code==200 and response.headers["cache-control"]=="no-store"
            assert d["schema"]==1 and d["scope"]=="workspace" and d["database"]["collections"]==want
            assert d["database"]["latency_ms"]>=0 and d["database"]["survives_restart"] is None
            assert d["git_commit"]=="a"*40 and d["rate_limiter"]=={"type":"Memory","mode":"configuration_only"}
            assert d["ai_providers"]["gemini"]=={"configured":True,"health":"not_checked"}
            assert d["ai_providers"]["groq"]=={"configured":False,"health":"not_checked"}
            assert all(p["health"]=="not_checked" for p in d["ai_providers"].values())
            assert "fixture-secret" not in response.text and "PRIVATE_" not in response.text
            limiter.assert_awaited_with(f"workspace_health:{uid}",max_per_min=12)
        assert all(not c.calls or {q["user_id"] for q in c.calls}=={"a","b","empty"} for c in db.collections.values())
        assert not db.collections["memories"].calls
        db.collections["notes"].fail=True;db.collections["tasks"].bad=True
        environment.clear()
        response=await client.get(detail,headers={"x-fixture-user":"a"});d=response.json()
        assert d["database"]["collections"]=={"notes":None,"tasks":None,"memories":1}
        assert d["database"]["status"]=="connected" and d["git_commit"] is None and "PRIVATE_" not in response.text
        assert not any(p["configured"] for p in d["ai_providers"].values())
        call_counts=[len(c.calls) for c in db.collections.values()]
        for failure in ("exception","bad-ping"):
            db.fail=failure=="exception";db.ping_result={"ok":0}
            response=await client.get(detail,headers={"x-fixture-user":"a"});d=response.json()
            assert d["status"]=="degraded" and d["database"]["latency_ms"] is None
            assert d["database"]["status"]=="disconnected" and all(v is None for v in d["database"]["collections"].values())
            assert [len(c.calls) for c in db.collections.values()]==call_counts
            assert (await client.get(public)).json()["status"]=="degraded"
    async with client_for(Database(),AsyncMock(),{},mock=True) as client:
        public_data=(await client.get(public)).json();data=(await client.get(detail,headers={"x-fixture-user":"a"})).json()
        assert public_data["status"]=="degraded" and public_data["database"]=={"status":"connected"}
        assert data["status"]=="degraded" and data["database"]["is_mock"] is True and data["database"]["survives_restart"] is False
    # A stalled database must time out rather than fabricate a healthy result.
    stalled=Database();cancelled=[]
    async def hang(_):
        try: await asyncio.sleep(30)
        finally: cancelled.append(True)
    stalled.command=hang
    async with client_for(stalled,AsyncMock(),{}) as client:
        response=await asyncio.wait_for(client.get(public),timeout=3)
        assert response.json()["status"]=="degraded" and cancelled==[True]
    print("PASS exact SystemHealth ASGI contract: public liveness/minimal/no-store, auth+rate, scoped counts A/B/empty, canonical memory, null partial/invalid counts, failed/timeout ping/no fake zero, mock, config-only provider/limiter, no revision fallback or key/body exposure")

def test_system_health_endpoint(): asyncio.run(exercise())
if __name__=="__main__": asyncio.run(exercise())
