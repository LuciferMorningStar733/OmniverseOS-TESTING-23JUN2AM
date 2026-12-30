"""Actual authenticated dashboard route with isolated mongomock data; no user records."""
import asyncio,importlib.util
from pathlib import Path
from datetime import datetime,timezone,timedelta
from unittest.mock import AsyncMock
import mongomock,httpx
from fastapi import FastAPI,Header,HTTPException
spec=importlib.util.spec_from_file_location("dashboard_snapshot",Path(__file__).resolve().parents[1]/"routers/analytics_activity.py")
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)

class Cursor:
    def __init__(self,cur):self.cur=cur
    def sort(self,*args):self.cur=self.cur.sort(*args);return self
    def limit(self,n):self.cur=self.cur.limit(n);return self
    async def to_list(self,n):return list(self.cur)[:n]
class Collection:
    def __init__(self,c):self.c=c;self.fail=False;self.queries=[]
    async def count_documents(self,query):
        assert "user_id" in query;self.queries.append(query)
        if self.fail:raise RuntimeError("private detail")
        return self.c.count_documents(query)
    def find(self,query,projection):
        assert "user_id" in query and projection.get("_id")==0 and "content" not in projection and "description" not in projection
        self.queries.append(query)
        if self.fail:raise RuntimeError("private detail")
        return Cursor(self.c.find(query,projection))
    def aggregate(self,operations):
        assert "user_id" in operations[0]["$match"];self.queries.append(operations[0]["$match"])
        if self.fail:raise RuntimeError("private detail")
        return Cursor(self.c.aggregate(operations))
async def exercise():
    uid="a";fixed=datetime(2026,12,30,12,tzinfo=timezone.utc)
    raw=mongomock.MongoClient().fixture;db={k:Collection(raw[k]) for k in (*module.COLLECTIONS.values(),"images","transactions","memories")}
    stamp=(fixed-timedelta(hours=1)).isoformat()
    for key in ("notes","cortex_memories","chat_messages"):
        raw[key].insert_many([{"user_id":uid,"created_at":stamp,"content":"PRIVATE BODY"},{"user_id":"b","created_at":stamp,"content":"OTHER_ACCOUNT"}])
    raw.memories.insert_many([{"user_id":uid} for _ in range(9)])
    raw.tasks.insert_many([
        {"id":"one","user_id":uid,"title":"Read chapter","status":"todo","created_at":stamp,"description":"PRIVATE BODY"},
        {"id":"two","user_id":uid,"title":"Practise chords","status":"doing","created_at":stamp},
        {"id":"three","user_id":uid,"title":"Finished","status":"done","created_at":stamp},
        {"id":"four","user_id":uid,"title":"Unclassified","status":"legacy","created_at":stamp},
        {"id":"other","user_id":"b","title":"OTHER_ACCOUNT","status":"todo","created_at":stamp},
    ])
    raw.events.insert_many([
        {"id":"e1","user_id":uid,"title":"Library visit","date":"2026-12-30","time":"10:15","created_at":stamp,"description":"PRIVATE BODY"},
        {"id":"e2","user_id":uid,"title":"Past meeting","date":"2026-12-29","time":"11:00","created_at":stamp},
        {"id":"e3","user_id":uid,"title":"No time","date":"2026-12-30","time":"99:99","created_at":stamp},
        {"id":"other","user_id":"b","title":"OTHER_ACCOUNT","date":"2026-12-30","time":"10:00","created_at":stamp},
    ])
    raw.transactions.insert_many([{"user_id":uid,"amount":.1,"type":"income"},{"user_id":uid,"amount":.2,"type":"income"},{"user_id":uid,"amount":.41,"type":"expense"},{"user_id":"b","amount":999,"type":"income"}])
    result=await module.collect_dashboard(db,uid,"2026-12-30",fixed);a=result["activity"]
    assert len(a["days"])==14 and a["days"][0]["date"]=="2026-12-17" and a["days"][-1]["date"]=="2026-12-30"
    assert a["totals"]=={"notes":1,"tasks":4,"events":3,"memories":1,"messages":1}
    assert result["tasks"]=={"total":4,"done":1,"open":2,"other":1}
    assert {r["title"] for r in result["focus"]["tasks"]["items"]}=={"Read chapter","Practise chords"}
    assert result["focus"]["events"]["items"]==[{"id":"e1","title":"Library visit","time":"10:15"},{"id":"e3","title":"No time","time":None}]
    assert not db["memories"].queries and not db["transactions"].queries
    assert "OTHER_ACCOUNT" not in str(result) and "PRIVATE BODY" not in str(result)
    legacy=await module.collect_legacy_summary(db,uid);assert legacy["memories"]==1 and legacy["tasks_done"]==1
    assert (legacy["income"],legacy["expense"],legacy["net"])==(.3,.41,-.11)
    raw.transactions.insert_one({"user_id":uid,"amount":"bad","type":"expense"})
    legacy=await module.collect_legacy_summary(db,uid);assert all(legacy[k] is None for k in ("income","expense","net"))
    raw.transactions.delete_many({"user_id":uid})
    raw.transactions.insert_many([{"user_id":uid,"amount":1,"type":"income"} for _ in range(1001)])
    legacy=await module.collect_legacy_summary(db,uid);assert legacy["income"] is None and legacy["net"] is None
    # Known zero and partial/capped are distinct.
    empty=await module.collect_dashboard(db,"empty","2026-12-30",fixed)
    assert empty["tasks"]=={"total":0,"done":0,"open":0,"other":0} and all(v==0 for v in empty["activity"]["totals"].values())
    raw.tasks.insert_many([{"user_id":uid,"title":f"Task {i}","id":str(i),"status":"todo","created_at":stamp} for i in range(7)])
    cap=await module.collect_dashboard(db,uid,"2026-12-30",fixed);assert cap["focus"]["tasks"]["status"]=="capped" and len(cap["focus"]["tasks"]["items"])==4
    db["tasks"].fail=True;db["notes"].fail=True
    partial=await module.collect_dashboard(db,uid,"2026-12-30",fixed)
    assert partial["tasks"] is None and partial["activity"]["totals"]["tasks"] is None and partial["activity"]["totals"]["notes"] is None
    assert partial["focus"]["tasks"]=={"status":"unavailable","items":[]} and "private detail" not in str(partial)
    db["tasks"].fail=False;db["notes"].fail=False
    async def auth(x_fixture_user:str=Header(default="")):
        if not x_fixture_user:raise HTTPException(401)
        return {"id":x_fixture_user}
    app=FastAPI();limiter=AsyncMock();app.include_router(module.create_analytics_activity_router(db,auth,limiter),prefix="/api")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as client:
        path="/api/analytics/dashboard";assert (await client.get(path,params={"date_key":"2026-12-30"})).status_code==401
        for invalid in ("2026-02-29","2026-12-5","not-a-date"):
            assert (await client.get(path,params={"date_key":invalid},headers={"x-fixture-user":"b"})).status_code==422
        r=await client.get(path,params={"date_key":"2026-12-30"},headers={"x-fixture-user":"b"})
        assert r.status_code==200 and r.headers["cache-control"]=="no-store"
        assert r.json()["tasks"]=={"total":1,"done":0,"open":1,"other":0} and r.json()["activity"]["totals"]["notes"]==1
        assert r.json()["focus"]["tasks"]["items"][0]["title"]=="OTHER_ACCOUNT" and "Read chapter" not in r.text
        limiter.assert_awaited_with("analytics_dashboard:b",max_per_min=12)
    print("PASS exact Dashboard ASGI/auth/no-store/date scope, 14 UTC days, canonical memory count, aggregate task status, bounded actual dated focus, no record body/other account/finance in snapshot, known zero/partial/cap, decimal legacy ledger + malformed/cap suppression.")
if __name__=="__main__":asyncio.run(exercise())
