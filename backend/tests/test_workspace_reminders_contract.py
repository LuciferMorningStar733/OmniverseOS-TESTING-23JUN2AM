"""Exact router ASGI and mock Mongo operations; no live account/provider."""
import asyncio,uuid,importlib.util
from datetime import datetime,timezone
from pathlib import Path
from unittest.mock import AsyncMock
import httpx,mongomock
from fastapi import FastAPI,Header,HTTPException
spec=importlib.util.spec_from_file_location("workspace_reminders",Path(__file__).resolve().parents[1]/"routers/workspace_reminders.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class Cursor:
    def __init__(self,c):self.c=c
    def sort(self,k):self.c=self.c.sort(k);return self
    def limit(self,n):self.c=self.c.limit(n);return self
    async def to_list(self,n):return list(self.c.limit(n))
class Adapter:
    def __init__(self,c):self.c=c;self.fail_after=False;self.fail_read=False
    def find(self,q,p):
        assert "user_id" in q
        if self.fail_read:raise RuntimeError("fixture source unavailable")
        return Cursor(self.c.find(q,p))
    async def find_one(self,q,p=None):
        assert "user_id" in q
        return self.c.find_one(q,p)
    async def count_documents(self,q):
        assert "user_id" in q
        return self.c.count_documents(q)
    async def update_one(self,q,op,upsert=False):
        assert "user_id" in q
        result=self.c.update_one(q,op,upsert=upsert)
        if self.fail_after:self.fail_after=False;raise RuntimeError("fixture receipt lost")
        return result

async def main():
    db=mongomock.MongoClient()["fixture"]
    adapters={k:Adapter(db[k]) for k in ["workspace_reminders","notes","tasks","events"]}
    async def auth(x_fixture_user:str=Header(default="")):
        if not x_fixture_user:raise HTTPException(401,"Missing fixture account")
        return {"id":x_fixture_user}
    now=[int(datetime(2026,12,30,6,tzinfo=timezone.utc).timestamp()*1000)]
    def app(persistent=True):
        a=FastAPI();a.include_router(m.create_workspace_reminders_router(adapters,auth,AsyncMock(),lambda:now[0],persistent=persistent),prefix="/api");return a
    a={"x-fixture-user":"a"};b={"x-fixture-user":"b"};path="/api/workspace-reminders"
    payload=lambda title,recur="none",op=None:{"title":title,"delay_ms":1000,"recur":recur,"operation_id":str(op or uuid.uuid4())}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app()),base_url="http://fixture") as c:
        assert (await c.get(path)).status_code==401
        req=payload("Check project")
        adapters["workspace_reminders"].fail_after=True
        r=await c.post(path,headers=a,json=req)
        assert r.status_code==200 and r.headers["cache-control"]=="no-store" and r.json()["stored"]
        id=r.json()["entry"]["id"];due=r.json()["entry"]["due_ms"]
        duplicates=await asyncio.gather(*[c.post(path,headers=a,json=req) for _ in range(12)])
        assert all(x.json()["entry"]["id"]==id for x in duplicates)
        assert db.workspace_reminders.count_documents({"user_id":"a"})==1
        assert (await c.post(path,headers=a,json={**req,"title":"different"})).status_code==409
        assert (await c.get(path,headers=b)).json()["items"]==[]
        assert (await c.post(path+"/"+id+"/cancel",headers=b)).status_code==404
        assert (await c.post(path+"/"+id+"/ack",headers=a,json={"due_ms":due})).status_code==409
        # No background activity; server's next clock check reports due.
        now[0]+=5000
        items=(await c.get(path,headers=a)).json()["items"];assert items[0]["status"]=="due" and items[0]["due_ms"]==due
        adapters["workspace_reminders"].fail_after=True
        acks=await asyncio.gather(*[c.post(path+"/"+id+"/ack",headers=a,json={"due_ms":due}) for _ in range(8)])
        assert all(x.status_code==200 and x.json()["acknowledged"] for x in acks)
        assert not (await c.get(path,headers=a)).json()["items"]
        repeat=(await c.post(path,headers=a,json=payload("Daily review","daily"))).json()["entry"]
        old=repeat["due_ms"];now[0]+=3*86400000+2000
        r=await c.post(path+"/"+repeat["id"]+"/ack",headers=a,json={"due_ms":old})
        assert r.json()["entry"]["due_ms"]==old+4*86400000
        again=await c.post(path+"/"+repeat["id"]+"/ack",headers=a,json={"due_ms":old})
        assert again.json()["entry"]["due_ms"]==old+4*86400000
        r=await c.post(path+"/"+repeat["id"]+"/cancel",headers=a)
        assert r.json()["entry"]["status"]=="cancelled"
        assert (await c.post(path+"/"+repeat["id"]+"/cancel",headers=a)).json()["cancelled"]
        for invalid in ({"title":""},{"delay_ms":0},{"delay_ms":True},{"delay_ms":m.MAX_DELAY+1},{"recur":"hourly"},{"command":"anything"},{"title":"line\nnext"}):
            assert (await c.post(path,headers=a,json={**payload("x"),**invalid})).status_code==422
        db.tasks.insert_many([{"user_id":"a","title":"Open A","status":"todo"},{"user_id":"a","title":"Doing A","status":"doing"},{"user_id":"a","title":"Done A","status":"done"},{"user_id":"b","title":"PRIVATE B","status":"todo"}])
        db.notes.insert_many([{"user_id":"a","title":"Note A","content":"not returned"},{"user_id":"b","title":"PRIVATE B","content":"secret"}])
        local=datetime.fromtimestamp(now[0]/1000,timezone.utc).astimezone(m.ZoneInfo("Asia/Kolkata"))
        upcoming=local+m.timedelta(hours=2)
        db.events.insert_many([{"user_id":"a","title":"Event A","date":upcoming.date().isoformat(),"time":upcoming.strftime("%H:%M")},{"user_id":"a","title":"bad","date":"not-a-date","time":"00:00"},{"user_id":"b","title":"PRIVATE B","date":upcoming.date().isoformat(),"time":upcoming.strftime("%H:%M")}])
        brief=(await c.get("/api/workspace-return-brief",headers=a,params={"tz":"Asia/Kolkata"})).json()
        assert brief["mode"]=="on-return-read-only" and brief["partial"] and len(brief["items"])==3
        assert "2 open task" in brief["items"][0]["title"] and "Doing A" in brief["items"][0]["body"]
        assert "Event A" in brief["items"][1]["body"] and "PRIVATE B" not in str(brief) and "not returned" not in str(brief)
        adapters["notes"].fail_read=True
        partial=(await c.get("/api/workspace-return-brief",headers=a)).json()
        assert partial["partial"] and partial["sources"]["notes"]=="unavailable"
        assert (await c.get("/api/workspace-return-brief",headers=a,params={"tz":"not-valid"})).status_code==422
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app(False)),base_url="http://fixture") as c:
        assert (await c.get(path,headers=a)).status_code==503
        assert (await c.post(path,headers=a,json=payload("No ephemeral write"))).status_code==503
    print("PASS: account scope, 12 exact idempotent retries, lost receipt, due readback, 8 concurrent acknowledgements, fixed recurrence, cancellation, 7 invalid edits, real scoped return summary/partial/timezone, ephemeral refusal.")
if __name__=="__main__":asyncio.run(main())
