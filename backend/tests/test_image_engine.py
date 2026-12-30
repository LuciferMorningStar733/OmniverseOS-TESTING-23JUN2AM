"""Exact engine workspace lifecycle with isolated raster and Motor-style test doubles."""
import asyncio
from io import BytesIO
from pathlib import Path
import sys,ast
from unittest.mock import AsyncMock
import pytest
import mongomock,httpx
from PIL import Image
from fastapi import FastAPI,Header,HTTPException
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from local_image_engine import OmniLocalImageEngine,ImageJobError,validate_asset,operation_job_id
from routers.image_workspace import create_image_workspace_router
from test_task_board_contract import Cursor

def png(width=256,height=256):
    # Benign synthetic QA fixture, never returned as a production-generated image.
    out=BytesIO();Image.new("RGB",(width,height),(31,72,101)).save(out,format="PNG");return out.getvalue()

class Collection:
    def __init__(self,raw):self.raw=raw;self.insert_fail=False;self.inserts=0
    async def insert_one(self,doc):
        if self.insert_fail:raise OSError("fixture insert unavailable")
        self.inserts+=1;return self.raw.insert_one(doc.copy())
    async def find_one(self,q,p=None):
        assert "user_id" in q;return self.raw.find_one(q,p)
    async def update_one(self,q,p):
        assert "user_id" in q;return self.raw.update_one(q,p)
    def find(self,q,p):
        assert "user_id" in q;return Cursor(self.raw.find(q,p))
class MotorDatabaseSimulator:
    def __init__(self):
        self.raw=mongomock.MongoClient().fixture
        self.ai_images=Collection(self.raw.ai_images);self.image_jobs=Collection(self.raw.image_jobs)
    def __bool__(self):raise NotImplementedError("Motor database has no truth value")
async def auth(x_fixture_user:str=Header(default="")):
    if not x_fixture_user:raise HTTPException(401)
    return {"id":x_fixture_user}
OP="96da4682-9b7a-49aa-b17e-bca0373d6e55"
OP2="96da4682-9b7a-49aa-b17e-bca0373d6e56"
PAYLOAD={"prompt":"A blue square fixture","engine":"local","width":256,"height":256,"steps":4,"operation_id":OP}
async def settled(engine,job,uid,db):
    for _ in range(100):
        data=await engine.get_job_status(job,uid,db)
        if data and data["status"] in ("completed","failed"):return data
        await asyncio.sleep(.01)
    raise AssertionError("Fixture job did not settle")

@pytest.mark.asyncio
async def test_motor_database_truth_testing_resilience():
    calls=[]
    engine=OmniLocalImageEngine(synthesize=lambda j:(calls.append(j["id"]) or png(j["width"],j["height"])))
    db=MotorDatabaseSimulator()
    job=await engine.enqueue_generation(**PAYLOAD,db_instance=db,user_id="fixture-A")
    status=await settled(engine,job,"fixture-A",db)
    assert status["status"]=="completed" and status["persisted"] is True
    assert status["image"]["mime"]=="image/png" and status["image"]["width"]==256 and status["image"]["byte_size"]==len(png())
    assert db.ai_images.inserts==1 and calls==[job]
    assert await engine.get_job_status(job,"fixture-B",db) is None
    assert await engine.enqueue_generation(**PAYLOAD,db_instance=db,user_id="fixture-A")==job
    assert calls==[job]
    with pytest.raises(ImageJobError) as exc:
        await engine.enqueue_generation(**{**PAYLOAD,"prompt":"different"},db_instance=db,user_id="fixture-A")
    assert exc.value.status==409
    # Durable operation receipt survives worker replacement without regeneration.
    restarted=OmniLocalImageEngine(synthesize=lambda j:(_ for _ in ()).throw(AssertionError("must not regenerate")))
    assert await restarted.enqueue_generation(**PAYLOAD,db_instance=db,user_id="fixture-A")==job
    recovered=await restarted.get_job_status(job,"fixture-A",db)
    assert recovered["status"]=="completed" and recovered["worker_observed"] is False and recovered["persisted"] is True

@pytest.mark.asyncio
async def test_invalid_bytes_dimensions_and_failed_history_receipt():
    for output in (b"not an image",png(128,128)):
        db=MotorDatabaseSimulator();engine=OmniLocalImageEngine(synthesize=lambda j:output)
        job=await engine.enqueue_generation(**PAYLOAD,db_instance=db,user_id="fixture-A")
        status=await settled(engine,job,"fixture-A",db)
        assert status["status"]=="failed" and "image" not in status and db.ai_images.inserts==0
    db=MotorDatabaseSimulator();db.ai_images.insert_fail=True
    engine=OmniLocalImageEngine(synthesize=lambda j:png())
    job=await engine.enqueue_generation(**PAYLOAD,db_instance=db,user_id="fixture-A")
    receipt=await settled(engine,job,"fixture-A",db)
    assert receipt["status"]=="completed" and not receipt["persisted"] and receipt["image"]["mime"]=="image/png"
    restarted=OmniLocalImageEngine(synthesize=lambda j:png())
    assert (await restarted.get_job_status(job,"fixture-A",db))["status"]=="unconfirmed"
    assert await restarted.enqueue_generation(**PAYLOAD,db_instance=db,user_id="fixture-A")==job

@pytest.mark.asyncio
async def test_scoped_workspace_routes_explicit_local_and_bounded_history():
    db=MotorDatabaseSimulator();calls=[]
    engine=OmniLocalImageEngine(synthesize=lambda j:(calls.append(j["id"]) or png()))
    limiter=AsyncMock();app=FastAPI();app.include_router(create_image_workspace_router(db,auth,limiter,engine),prefix="/api")
    base="/api/ai/image/workspace";a={"x-fixture-user":"fixture-A"};b={"x-fixture-user":"fixture-B"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as c:
        assert (await c.get(base+"/status")).status_code==401
        s=await c.get(base+"/status",headers=a);assert s.json()["local_available"] and not s.json()["cloud_available"] and s.headers["cache-control"]=="no-store"
        for invalid in [{**PAYLOAD,"engine":"cloud"},{**PAYLOAD,"width":1032},{**PAYLOAD,"steps":9},{**PAYLOAD,"prompt":" "},{**PAYLOAD,"seed":True},{**PAYLOAD,"negative_prompt":"ignored"},{**PAYLOAD,"operation_id":"bad"}]:
            assert (await c.post(base+"/generate",headers=a,json=invalid)).status_code==422,invalid
        assert calls==[]
        res=await c.post(base+"/generate",headers=a,json=PAYLOAD);assert res.status_code==200
        job=res.json()["generation_id"];assert res.json()["operation_id"]==OP and res.json()["prompt"]==PAYLOAD["prompt"]
        await settled(engine,job,"fixture-A",db)
        assert (await c.get(base+"/jobs/"+job,headers=a)).json()["status"]=="completed"
        assert (await c.get(base+"/jobs/"+job,headers=b)).status_code==404
        assert (await c.get(base+"/operation/"+OP,headers=b)).status_code==404
        got=(await c.get(base+"/operation/"+OP,headers=a)).json();assert got["generation_id"]==job and got["persisted"]
        again=(await c.post(base+"/generate",headers=a,json=PAYLOAD)).json();assert again["generation_id"]==job and calls==[job]
        assert (await c.post(base+"/generate",headers=a,json={**PAYLOAD,"prompt":"new prompt"})).status_code==409
        assert (await c.get(base+"/pending",headers=a)).json()["items"]==[]
        db.raw.ai_images.insert_one({"id":"old-url","user_id":"fixture-A","prompt":"Legacy external reference","url":"https://example.invalid/image","created_at":"2026-12-30T12:00:00Z"})
        hist=(await c.get(base+"/history",headers=a)).json();assert len(hist["items"])==1 and hist["invalid_count"]==1
        assert hist["items"][0]["id"]==job and "user_id" not in hist["items"][0] and "url" not in hist["items"][0]
        assert (await c.get(base+"/history",headers=b)).json()["items"]==[]
    # New pending operations are discoverable by scoped durable receipt after process loss.
    pending_id=operation_job_id("fixture-A",OP2)
    db.raw.image_jobs.insert_one({"_id":pending_id,"id":pending_id,"user_id":"fixture-A","operation_id":OP2,"prompt":"Fixture pending","engine":"local","width":256,"height":256,"steps":4,"seed":3,"requested_seed":None,"status":"generating","created_at":"2026-12-30T12:00:00Z"})
    assert (await engine.get_job_status(pending_id,"fixture-A",db))["status"]=="unconfirmed"

@pytest.mark.asyncio
async def test_unconfigured_local_never_queues_or_downloads():
    db=MotorDatabaseSimulator();engine=OmniLocalImageEngine()
    engine._discover=lambda:None
    assert engine.get_status()["local_available"] is False
    with pytest.raises(ImageJobError) as ex:await engine.enqueue_generation(**PAYLOAD,user_id="fixture-A",db_instance=db)
    assert ex.value.status==503 and db.image_jobs.inserts==0

@pytest.mark.asyncio
async def test_per_worker_active_limit_and_same_operation_during_generation():
    import threading
    release=threading.Event();started=threading.Event();calls=[]
    def synth(j):
        calls.append(j["id"]);started.set()
        if not release.wait(5):raise RuntimeError("fixture did not release")
        return png()
    db=MotorDatabaseSimulator();engine=OmniLocalImageEngine(synthesize=synth)
    first=await engine.enqueue_generation(**PAYLOAD,user_id="fixture-A",db_instance=db)
    try:
        for _ in range(100):
            if started.is_set():break
            await asyncio.sleep(.01)
        assert started.is_set()
        assert await engine.enqueue_generation(**PAYLOAD,user_id="fixture-A",db_instance=db)==first
        with pytest.raises(ImageJobError) as exc:
            await engine.enqueue_generation(**{**PAYLOAD,"operation_id":OP2},user_id="fixture-A",db_instance=db)
        assert exc.value.status==429 and db.image_jobs.inserts==1
    finally:release.set()
    assert (await settled(engine,first,"fixture-A",db))["status"]=="completed" and calls==[first]

def test_asset_rejects_bad_and_preserves_actual_mime():
    assert validate_asset(png())["mime"]=="image/png"
    with pytest.raises((ValueError,OSError)):validate_asset(b"invalid")
    with pytest.raises(ValueError):validate_asset(png(),(128,128))

def test_active_server_routes_use_owner_and_requested_engine():
    root=Path(__file__).resolve().parents[1]
    tree=ast.parse((root/"server.py").read_text())
    text={n.name:ast.unparse(n) for n in tree.body if isinstance(n,ast.AsyncFunctionDef)}
    assert 'user["id"]' in text["get_image_generation_status"] or "user['id']" in text["get_image_generation_status"]
    assert "engine=req.engine" in text["async_image_generate"]
    assert "create_image_workspace_router" in (root/"server.py").read_text()

if __name__=="__main__":
    asyncio.run(test_motor_database_truth_testing_resilience())
    asyncio.run(test_invalid_bytes_dimensions_and_failed_history_receipt())
    asyncio.run(test_scoped_workspace_routes_explicit_local_and_bounded_history())
    asyncio.run(test_unconfigured_local_never_queues_or_downloads())
    asyncio.run(test_per_worker_active_limit_and_same_operation_during_generation())
    test_asset_rejects_bad_and_preserves_actual_mime()
    test_active_server_routes_use_owner_and_requested_engine()
    print("PASS scoped image jobs: isolated Motor truth-value, durable same-operation and recovery, explicit local-only engine, validated actual fixture PNG and wrong size/bytes, history receipt partial, scoped status/history and pending, invalid request gates, no downloads or live provider.")
