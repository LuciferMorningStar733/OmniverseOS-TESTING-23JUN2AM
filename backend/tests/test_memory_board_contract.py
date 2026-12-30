"""Exact memory board routes and existing retrieval function, isolated benign fixtures only."""
import asyncio,ast,sys
from datetime import datetime,timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import mongomock,httpx
from fastapi import FastAPI,Header,HTTPException
from routers.memory_board import create_memory_board_router
from test_task_board_contract import Cursor

class Collection:
 def __init__(self,raw):self.raw=raw;self.drop=False;self.writes=[]
 def find(self,q,p):
  assert "user_id" in q;return Cursor(self.raw.find(q,p))
 async def count_documents(self,q,limit):
  assert "user_id" in q;return self.raw.count_documents(q,limit=limit)
 async def find_one(self,q,p=None):
  assert "user_id" in q;return None if self.drop else self.raw.find_one(q,p)
 async def update_one(self,q,update,upsert=False):
  assert "user_id" in q;self.writes.append((q,update));return self.raw.update_one(q,update,upsert=upsert)
 async def update_many(self,q,update):
  assert "user_id" in q;return self.raw.update_many(q,update)
 async def delete_one(self,q):
  assert "user_id" in q;return self.raw.delete_one(q)
class DB:
 def __init__(self,raw):self.cortex_memories=Collection(raw.cortex_memories);self.memory_activity=Collection(raw.memory_activity)
async def auth(x_fixture_user:str=Header(default="")):
 if not x_fixture_user:raise HTTPException(401)
 return {"id":x_fixture_user}
STAMP="2026-12-30T12:00:00Z"
FIELDS={"title":"Circuit study","content":"  Line one 😀\r\nLine two  ","category":"Other","importance_score":.5,"pinned":False,"never_forget":False}
def record(mid,uid="a",**kwargs):
 return {"id":mid,"user_id":uid,**FIELDS,"created_at":STAMP,"updated_at":STAMP,"last_used":None,"use_count":0,
         "embedding":[.1,.2],"source_message":"synthetic origin",**kwargs}
async def exercise():
 raw=mongomock.MongoClient().fixture;db=DB(raw);limiter=AsyncMock()
 raw.cortex_memories.insert_many([record("old"),record("old","b",title="Different account"),record("bad",content=" "),record("dupe"),record("dupe",title="duplicate"),record("unknown",created_at="bad",use_count="bad")])
 app=FastAPI();app.include_router(create_memory_board_router(db,auth,limiter,lambda:STAMP),prefix="/api")
 base="/api/memories/board";a={"x-fixture-user":"a"};b={"x-fixture-user":"b"}
 async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as c:
  assert (await c.get(base)).status_code==401
  res=await c.get(base,headers=a);data=res.json();assert res.headers["cache-control"]=="no-store" and data["schema"]==1 and data["invalid_count"]==3 and not data["has_more"]
  rows={x["id"]:x for x in data["items"]};assert set(rows)=={"old","unknown"} and rows["unknown"]["created_at"] is None and rows["unknown"]["use_count"] is None
  assert rows["old"]["indexing"]=="legacy_unknown" and rows["old"]["content"]==FIELDS["content"]
  assert not any(k in res.text for k in ['"embedding":','"source_message":','"user_id":','Different account'])
  assert (await c.get(base,headers=b)).json()["items"][0]["title"]=="Different account"
  assert (await c.get(base,headers={"x-fixture-user":"empty"})).json()["items"]==[]
  # Exact, idempotent keyword-only creation with lost receipt.
  payload={**FIELDS,"title":"","operation_id":"96da4682-9b7a-49aa-b17e-bca0373d6e55"}
  db.cortex_memories.drop=True
  assert (await c.post(base,json=payload,headers=a)).status_code==503
  db.cortex_memories.drop=False
  created=(await c.post(base,json=payload,headers=a)).json()
  idem=(await c.post(base,json=payload,headers=a)).json()
  assert created==idem and created["operation_id"]==payload["operation_id"] and created["title"]=="" and created["content"]==FIELDS["content"] and created["indexing"]=="keyword_only" and created["last_used"] is None
  saved=raw.cortex_memories.find_one({"id":created["id"],"user_id":"a"});assert saved["embedding"]==[] and saved["source_message"]==""
  assert raw.cortex_memories.count_documents({"user_id":"a","id":created["id"]})==1
  assert (await c.post(base,json={**payload,"title":"Conflict"},headers=a)).status_code==409
  other=(await c.post(base,json=payload,headers=b)).json();assert other["id"]!=created["id"]
  for invalid in [{**payload,"content":" "},{**payload,"category":"bad"},{**payload,"pinned":1},{**payload,"importance_score":1.1},{**payload,"title":"x"*501},{**payload,"embedding":[1]}, {**payload,"operation_id":"bad"}]:
   assert (await c.post(base,headers=a,json=invalid)).status_code==422,invalid
  old="/api/memories/old/board"
  # Narrow metadata CAS must keep content, source, vector and unrelated fields intact.
  r=await c.patch(old,json={"expected":{"pinned":False},"changes":{"pinned":True}},headers=a)
  assert r.status_code==200 and r.json()["pinned"] and r.json()["indexing"]=="legacy_unknown"
  row=raw.cortex_memories.find_one({"id":"old","user_id":"a"});assert row["embedding"]==[.1,.2] and row["source_message"]=="synthetic origin" and row["content"]==FIELDS["content"]
  assert (await c.patch(old,json={"expected":{"pinned":False},"changes":{"pinned":True}},headers=a)).status_code==409
  assert (await c.patch(old,json={"expected":{"pinned":True},"changes":{"importance_score":.6}},headers=a)).status_code==422
  assert (await c.patch(old,json={"expected":{"pinned":True},"changes":{"pinned":None}},headers=a)).status_code==422
  assert (await c.patch("/api/memories/dupe/board",json={"expected":{"pinned":False},"changes":{"pinned":True}},headers=a)).status_code==409
  r=await c.patch(old,json={"expected":{"content":FIELDS["content"]},"changes":{"content":"Edited local text"}},headers=a)
  assert r.status_code==200 and r.json()["indexing"]=="keyword_only" and r.json()["pinned"]
  row=raw.cortex_memories.find_one({"id":"old","user_id":"a"});assert row["embedding"]==[] and row["source_message"]=="synthetic origin" and row["pinned"]
  # Delete must match the record-specific full fields, not stale preview.
  assert (await c.request("DELETE",old,json={"expected":FIELDS},headers=a)).status_code==409
  actual={**FIELDS,"content":"Edited local text","pinned":True}
  assert (await c.request("DELETE",old,json={"expected":actual},headers=a)).json()=={"ok":True,"id":"old"}
  assert raw.cortex_memories.find_one({"id":"old","user_id":"b"}) is not None
  assert (await c.request("DELETE",old,json={"expected":actual},headers=a)).status_code==404
  # Bounded complete/capped snapshot.
  raw.cortex_memories.insert_many([record(f"cap-{i}","cap") for i in range(205)])
  cap=(await c.get(base,headers={"x-fixture-user":"cap"})).json();assert cap["has_more"] and len(cap["items"])==200
  raw.memory_activity.insert_many([{"user_id":"a","date":"2026-12-30","count":3},{"user_id":"a","date":"2026-12-29","count":2},{"user_id":"b","date":"2026-12-30","count":99},{"user_id":"a","date":"2026-12-31","count":100}])
  t=(await c.get(base+"/timeline",headers=a)).json()
  assert t["status"]=="complete" and len(t["days"])==364 and t["end_date"]=="2026-12-30" and t["total_retrievals"]==5 and t["total_active_days"]==2 and t["max_count"]==3
  raw.memory_activity.insert_one({"user_id":"a","date":"2026-12-29","count":1})
  assert (await c.get(base+"/timeline",headers=a)).json()=={"schema":1,"status":"incomplete","days":None}

 # Exact retrieval function: no query embedding call when only keyword records.
 raw.cortex_memories.insert_one(record("key","kw",embedding=[],embedding_source="keyword_only",title="Circuit",content="Circuit study"))
 server=Path(__file__).resolve().parents[1]/"server.py"
 node=next(x for x in ast.parse(server.read_text()).body if isinstance(x,ast.AsyncFunctionDef) and x.name=="get_relevant_memories")
 node.decorator_list=[];node.args.defaults=[]
 generate=AsyncMock(return_value=[1,0]);namespace={"db":db,"generate_embedding_async":generate,"datetime":datetime,"timezone":timezone,"now_iso":lambda:STAMP,
  "MemoryRelevantReq":SimpleNamespace,"cosine_similarity":lambda a,b:.5}
 exec(compile(ast.Module(body=[node],type_ignores=[]),str(server),"exec"),namespace)
 result=await namespace["get_relevant_memories"](SimpleNamespace(query="Circuit",limit=5),{"id":"kw"})
 assert len(result)==1 and result[0]["match_kind"]=="keyword_overlap" and result[0]["vector_similarity"] is None and result[0]["keyword_overlap_score"]==.25
 assert "Keyword overlap" in result[0]["relevance_reason"] and "Vector Similarity" not in result[0]["relevance_reason"];generate.assert_not_awaited()
 raw.cortex_memories.insert_one(record("vector","kw",embedding=[1,0],title="Vector"))
 result=await namespace["get_relevant_memories"](SimpleNamespace(query="Circuit",limit=5),{"id":"kw"})
 vector=next(m for m in result if m["id"]=="vector")
 assert vector["match_kind"]=="vector" and vector["vector_similarity"]==.5 and "Vector Similarity" in vector["relevance_reason"]
 generate.assert_awaited_once_with("Circuit")
 print("PASS Memory Board isolated auth/scoping, Unicode/exact receipt/idempotency, 7 invalid create, narrow flag CAS preserves vector/source, keyword-only edit, explicit CAS delete, 200 cap, UTC timeline/duplicate rejection, exact keyword/vector retrieval labels and no keyword-only provider call (mocked ASGI, no live providers or real records).")
if __name__=="__main__":asyncio.run(exercise())
