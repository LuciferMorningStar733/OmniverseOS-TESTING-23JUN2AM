"""Exact activity route contract with isolated fake collection/query transport."""
import asyncio
from datetime import datetime,timedelta,timezone
from pathlib import Path
import importlib.util
from unittest.mock import AsyncMock

import httpx
from fastapi import FastAPI, Header, HTTPException

BASE=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("activity_contract",BASE/"routers"/"analytics_activity.py")
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class Cursor:
    def __init__(self,rows): self.rows=rows
    async def to_list(self,length):
        assert length==mod.HISTORY_LIMIT+1
        return self.rows[:length]

class Collection:
    def __init__(self,rows=(),fail_total=False,fail_history=False):
        self.rows=list(rows);self.fail_total=fail_total;self.fail_history=fail_history
        self.queries=[]
    async def count_documents(self,query):
        assert set(query)=={"user_id"}
        self.queries.append(query)
        if self.fail_total: raise RuntimeError("count unavailable")
        return sum(x["user_id"]==query["user_id"] for x in self.rows)
    def find(self,query,projection):
        assert set(query)=={"user_id","$or"}
        assert projection=={"_id":0,"created_at":1}
        assert len(query["$or"])==2
        self.queries.append(query)
        if self.fail_history:raise RuntimeError("read unavailable")
        def matches(row):
            if row.get("user_id")!=query["user_id"]:return False
            value=row.get("created_at")
            for clause in query["$or"]:
                bounds=clause["created_at"];start,stop=bounds["$gte"],bounds["$lt"]
                if type(value) is type(start) and start<=value<stop:return True
            return False
        return Cursor([{"created_at":r.get("created_at")} for r in self.rows if matches(r)])

def fixture_db(now):
    d={name:Collection() for name in mod.COLLECTIONS.values()}
    def row(uid,stamp):return {"user_id":uid,"created_at":stamp,"content":"DO_NOT_RETURN"}
    yesterday=now-timedelta(days=1)
    d["notes"]=Collection([row("a",now.isoformat()),row("a",yesterday.isoformat()),row("b",now.isoformat()),row("a",(now-timedelta(days=200)).isoformat()),row("a",None)])
    d["tasks"]=Collection([row("a",now),row("a",yesterday),row("a",now+timedelta(hours=1))])
    d["events"]=Collection([])
    d["cortex_memories"]=Collection([row("a",now.isoformat()),row("b",now.isoformat())])
    d["chat_messages"]=Collection([row("a",yesterday.isoformat()),row("a",yesterday.isoformat())])
    d["memories"]=Collection([row("a",now.isoformat())]*9) # not the actual Cortex store
    return d

async def exercise():
    fixed=datetime(2026,12,30,12,0,tzinfo=timezone.utc)
    db=fixture_db(fixed)
    result=await mod.collect_activity(db,"a",fixed)
    assert len(result["days"])==112 and result["timezone"]=="UTC"
    assert result["days"][0]["date"]=="2026-09-10" and result["days"][-1]["date"]=="2026-12-30"
    assert result["totals"]=={"notes":4,"tasks":3,"events":0,"memories":1,"messages":2}
    assert result["days"][-1]=={"date":"2026-12-30","notes":1,"tasks":1,"events":0,"memories":1,"messages":0}
    assert result["days"][-2]=={"date":"2026-12-29","notes":1,"tasks":1,"events":0,"memories":0,"messages":2}
    assert all(x["events"]==0 for x in result["days"])
    assert not db["memories"].queries
    # UTC offsets and BSON datetimes parsed without inventing dates.
    assert mod._parse_created_at("2026-12-31T01:00:00+05:30").date().isoformat()=="2026-12-30"
    assert mod._parse_created_at("nonsense") is None
    # Failure, cap and genuine empty are not merged into zero.
    db["notes"].fail_history=True
    db["tasks"].fail_total=True
    db["chat_messages"]=Collection([{"user_id":"a","created_at":fixed.isoformat()}]*(mod.HISTORY_LIMIT+1))
    partial=await mod.collect_activity(db,"a",fixed)
    assert partial["totals"]["notes"]==4 and partial["sources"]["notes"]=="unavailable"
    assert partial["totals"]["tasks"] is None and partial["sources"]["tasks"]=="complete"
    assert partial["totals"]["messages"]==mod.HISTORY_LIMIT+1 and partial["sources"]["messages"]=="capped"
    assert all(row["notes"] is None and row["messages"] is None and row["events"]==0 for row in partial["days"])
    # Actual HTTP route factory uses supplied DB/auth; a missing auth header
    # prevents collection reads. Separate user sees only their own counts.
    now=datetime.now(timezone.utc)
    route_db=fixture_db(now)
    limit=AsyncMock()
    async def auth(x_fixture_user:str=Header(default="")):
        if not x_fixture_user:raise HTTPException(401,"Missing fixture auth")
        return {"id":x_fixture_user}
    app=FastAPI()
    app.include_router(mod.create_analytics_activity_router(route_db,auth,limit),prefix="/api")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as client:
        unauth=await client.get("/api/analytics/activity")
        assert unauth.status_code==401 and not any(c.queries for c in route_db.values())
        r=await client.get("/api/analytics/activity",headers={"x-fixture-user":"b"})
        assert r.status_code==200
        assert r.json()["totals"]=={"notes":1,"tasks":0,"events":0,"memories":1,"messages":0}
        assert "DO_NOT_RETURN" not in r.text and "content" not in r.text
        limit.assert_awaited_once_with("analytics_activity:b",max_per_min=12)
        assert all(q["user_id"]=="b" for c in route_db.values() for q in c.queries)
    server=(BASE/"server.py").read_text()
    assert server.count('app.include_router(create_analytics_activity_router(db, get_current_user, rate_limit), prefix="/api")')==1
    print("PASS: exact activity route/factory, UTC dates, correct Cortex collection, user scoping and auth, no private body, partial/cap/zero, actual registration (mock collection/ASGI).")

def test_activity_contract():
    asyncio.run(exercise())

if __name__=="__main__":test_activity_contract()


async def exercise_mongomock(mongomock):
    """Optional independent check using Mongo query emulation, not production."""
    client=mongomock.MongoClient(tz_aware=True)
    raw=client["activity_fixture"]
    now=datetime(2026,12,30,12,tzinfo=timezone.utc)
    for name,collection in fixture_db(now).items():
        if collection.rows:raw[name].insert_many([dict(row) for row in collection.rows])
    class Adapter:
        def __init__(self,col):self.col=col
        async def count_documents(self,query):return self.col.count_documents(query)
        def find(self,query,projection):return Cursor(list(self.col.find(query,projection)))
    class DB:
        def __getitem__(self,name):return Adapter(raw[name])
    result=await mod.collect_activity(DB(),"a",now)
    assert result["days"][-1]=={"date":"2026-12-30","notes":1,"tasks":1,"events":0,"memories":1,"messages":0}
    assert result["days"][-2]=={"date":"2026-12-29","notes":1,"tasks":1,"events":0,"memories":0,"messages":2}
    assert result["totals"]=={"notes":4,"tasks":3,"events":0,"memories":1,"messages":2}
    other=await mod.collect_activity(DB(),"b",now)
    assert other["totals"]=={"notes":1,"tasks":0,"events":0,"memories":1,"messages":0}
    print("PASS: independent mongomock 4.3.0 query emulation, ISO and BSON timestamps, UTC day counts, account isolation.")

def test_mongomock_activity_contract():
    import pytest
    mongomock=pytest.importorskip("mongomock")
    asyncio.run(exercise_mongomock(mongomock))
