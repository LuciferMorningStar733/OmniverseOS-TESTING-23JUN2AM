"""Exercise exact clipboard routes against benign synthetic strings only."""
import asyncio
from pathlib import Path
import sys
from unittest.mock import AsyncMock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import mongomock,httpx
from fastapi import FastAPI,Header,HTTPException
from routers.clipboard_board import create_clipboard_board_router
from test_task_board_contract import Cursor
class Snippets:
 def __init__(self,raw):self.raw=raw;self.drop_receipt=False
 def find(self,q,p):return Cursor(self.raw.find(q,p))
 async def update_one(self,q,p,upsert=False):return self.raw.update_one(q,p,upsert=upsert)
 async def find_one(self,q,p):return None if self.drop_receipt else self.raw.find_one(q,p)
 async def count_documents(self,q,limit):return self.raw.count_documents(q,limit=limit)
 async def delete_one(self,q):return self.raw.delete_one(q)
class DB:
 def __init__(self,raw):self.clipboard=Snippets(raw.clipboard)
async def auth(x_fixture_user:str=Header(default="")):
 if not x_fixture_user:raise HTTPException(401)
 return {"id":x_fixture_user}
async def exercise():
 stamp="2026-12-30T12:00:00Z";raw=mongomock.MongoClient().fixture;db=DB(raw);limiter=AsyncMock()
 def rec(i,content,label="",uid="fixture",created=stamp):
  return {"id":i,"content":content,"label":label,"user_id":uid,"created_at":created}
 raw.clipboard.insert_many([rec("one","  circuit \n\tline 2  ","Notes"),rec("unknown","  ","Whitespace",created="bad"),
  rec("bad",""),rec("duplicate","One"),rec("duplicate","Two"),rec("other","Different fixture",uid="other")])
 app=FastAPI();app.include_router(create_clipboard_board_router(db,auth,limiter,lambda:stamp),prefix="/api")
 async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as c:
  path="/api/clipboard/board";headers={"x-fixture-user":"fixture"}
  assert (await c.get(path)).status_code==401
  res=await c.get(path,headers=headers);data=res.json()
  assert res.headers["cache-control"]=="no-store" and data["schema"]==1 and data["invalid_count"]==3 and not data["has_more"]
  items={item["id"]:item for item in data["items"]}
  assert items["one"]["content"]=="  circuit \n\tline 2  " and items["unknown"]["created_at"] is None
  assert set(items)=={"one","unknown"} and "user_id" not in res.text
  payload={"content":" \tExample 😀\r\n  line 2  \n","label":" label ","operation_id":"96da4682-9b7a-49aa-b17e-bca0373d6e55"}
  responses=await asyncio.gather(*[c.post(path,json=payload,headers=headers) for _ in range(10)])
  assert all(r.status_code==200 for r in responses);received=responses[0].json()
  assert received["content"]==payload["content"] and received["label"]==payload["label"] and all(r.json()==received for r in responses)
  assert raw.clipboard.count_documents({"id":received["id"]})==1
  assert (await c.post(path,json={**payload,"content":"different"},headers=headers)).status_code==409
  for changed in ({"content":""},{"content":"x"*20001},{"label":"a"*121},{"operation_id":"bad"}):
   assert (await c.post(path,json={**payload,**changed},headers=headers)).status_code==422
  second={**payload,"operation_id":"86da4682-9b7a-49aa-b17e-bca0373d6e55"}
  db.clipboard.drop_receipt=True;assert (await c.post(path,json=second,headers=headers)).status_code==503
  db.clipboard.drop_receipt=False;assert (await c.post(path,json=second,headers=headers)).status_code==200
  assert raw.clipboard.count_documents({"user_id":"fixture","content":payload["content"]})==2
  assert (await c.delete("/api/clipboard/duplicate/board",headers=headers)).status_code==409
  res=await c.delete("/api/clipboard/one/board",headers=headers);assert res.json()=={"ok":True,"id":"one"}
  assert raw.clipboard.count_documents({"id":"one"})==0 and raw.clipboard.count_documents({"id":"other"})==1
  raw.clipboard.insert_many([rec(str(i),"benign snippet",uid="many") for i in range(201)])
  d=(await c.get(path,headers={"x-fixture-user":"many"})).json();assert len(d["items"])==200 and d["has_more"] and d["invalid_count"]==0
 print("PASS isolated clipboard ASGI: exact Unicode/whitespace, no-store/scoped list, legacy incomplete/unknown, 200 cap, same-operation save and lost receipt recovery, validation, confirmed deletion. No live clipboard or records.")
def test_clipboard_board_contract():asyncio.run(exercise())
if __name__=="__main__":asyncio.run(exercise())
