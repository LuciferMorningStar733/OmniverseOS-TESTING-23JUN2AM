"""Calendar route tests use only a synthetic local database and ASGI transport."""
import asyncio
from unittest.mock import AsyncMock
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import mongomock,httpx
from fastapi import FastAPI,Header,HTTPException
from routers.calendar_board import create_calendar_board_router
from test_task_board_contract import Cursor
class Events:
 def __init__(self,raw):self.raw=raw;self.drop_receipt=False
 def find(self,q,p):return Cursor(self.raw.find(q,p))
 async def update_one(self,q,p,upsert=False):return self.raw.update_one(q,p,upsert=upsert)
 async def find_one(self,q,p):return None if self.drop_receipt else self.raw.find_one(q,p)
 async def count_documents(self,q,limit):return self.raw.count_documents(q,limit=limit)
 async def delete_one(self,q):return self.raw.delete_one(q)
class DB:
 def __init__(self,raw):self.events=Events(raw.events)
async def auth(x_fixture_user:str=Header(default="")):
 if not x_fixture_user:raise HTTPException(401)
 return {"id":x_fixture_user}
async def exercise():
 raw=mongomock.MongoClient().fixture;db=DB(raw);stamp="2026-12-30T12:00:00Z";limiter=AsyncMock()
 def event(id,title,day,time,uid="fixture"):
  return {"id":id,"title":title,"date":day,"time":time,"description":"","color":"#00F0FF","user_id":uid,"created_at":stamp}
 raw.events.insert_many([event("one","Interview","2026-12-30","17:30"),event("old","Legacy","2026-12-30","unknown"),
  event("invalid","Bad day","2026-02-30","09:00"),event("duplicate","A","2026-12-30","09:00"),
  event("duplicate","B","2026-12-30","10:00"),event("else","Other workspace","2026-12-30","10:00","other")])
 app=FastAPI();app.include_router(create_calendar_board_router(db,auth,limiter,lambda:stamp),prefix="/api")
 async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as c:
  path="/api/events/calendar";headers={"x-fixture-user":"fixture"}
  assert (await c.get(path)).status_code==401
  res=await c.get(path,headers=headers);board=res.json();assert res.status_code==200 and res.headers["cache-control"]=="no-store"
  assert board["invalid_count"]==3 and not board["has_more"] and board["limit"]==200
  assert {e["id"]:e["time"] for e in board["items"]}=={"one":"17:30","old":None}
  payload={"title":"  New meeting  ","date":"2028-02-29","time":"23:00","color":"#00F0FF","description":"Bring notes","operation_id":"69da4682-9b7a-49aa-b17e-bca0373d6e55"}
  responses=await asyncio.gather(*[c.post(path,json=payload,headers=headers) for _ in range(10)])
  assert all(r.status_code==200 for r in responses);receipt=responses[0].json()
  assert all(r.json()==receipt for r in responses) and receipt["title"]=="New meeting" and receipt["date"]=="2028-02-29"
  assert raw.events.count_documents({"id":receipt["id"]})==1
  assert (await c.post(path,json={**payload,"title":"Different meeting"},headers=headers)).status_code==409
  for changed in ({"date":"2027-02-29"},{"date":"2026-12-30T00:00:00Z"},{"time":"24:00"},{"title":" "},{"color":"bad"}):
   assert (await c.post(path,json={**payload,**changed},headers=headers)).status_code==422
  db.events.drop_receipt=True
  second={**payload,"operation_id":"79da4682-9b7a-49aa-b17e-bca0373d6e55"}
  assert (await c.post(path,json=second,headers=headers)).status_code==503
  db.events.drop_receipt=False
  assert (await c.post(path,json=second,headers=headers)).status_code==200
  assert raw.events.count_documents({"title":"New meeting","user_id":"fixture"})==2
  assert (await c.delete("/api/events/duplicate/calendar",headers=headers)).status_code==409
  res=await c.delete("/api/events/one/calendar",headers=headers);assert res.json()=={"ok":True,"id":"one"}
  assert raw.events.count_documents({"id":"one"})==0 and raw.events.count_documents({"id":"else"})==1
  raw.events.insert_many([event(f"many{i}",f"Event {i}","2026-12-31","10:00","many") for i in range(201)])
  d=(await c.get(path,headers={"x-fixture-user":"many"})).json();assert len(d["items"])==200 and d["has_more"] and d["invalid_count"]==0
 print("PASS Calendar isolated ASGI: date/time validation and legacy unknown time, scoped snapshot/cap, same-operation receipt/duplicate suppression, lost receipt retry, explicit confirmed deletion and no live backend")
def test_calendar_board_contract():asyncio.run(exercise())
if __name__=="__main__":asyncio.run(exercise())
