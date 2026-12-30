"""Exact new routes and input model against isolated synthetic fixtures."""
import asyncio,importlib.util,ast
from pathlib import Path
from unittest.mock import AsyncMock
import mongomock,httpx
from fastapi import FastAPI, Header, HTTPException
from pydantic import ValidationError
root=Path(__file__).resolve().parents[1]
def load(name,path):
 spec=importlib.util.spec_from_file_location(name,root/path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
module=load("task_board", "routers/task_board.py");entry=load("task_entry","core/task_entry.py")
class Cursor:
 def __init__(self,c):self.c=c
 def sort(self,*a):self.c=self.c.sort(*a);return self
 def limit(self,n):self.c=self.c.limit(n);return self
 async def to_list(self,n):return list(self.c)[:n]
class Collection:
 def __init__(self,c):self.c=c;self.fail_readback=False
 def find(self,q,p):assert "user_id" in q and p.get("_id")==0;return Cursor(self.c.find(q,p))
 async def count_documents(self,q,limit):assert "user_id" in q;return self.c.count_documents(q,limit=limit)
 async def update_one(self,q,p):assert "user_id" in q and set(p["$set"])=={"status","updated_at"};return self.c.update_one(q,p)
 async def find_one(self,q,p):assert "user_id" in q;return None if self.fail_readback else self.c.find_one(q,p)
 async def delete_one(self,q):assert "user_id" in q;return self.c.delete_one(q)
class DB:
 def __init__(self,raw):self.tasks=Collection(raw.tasks)
async def auth(x_fixture_user:str=Header(default="")):
 if not x_fixture_user:raise HTTPException(401)
 return {"id":x_fixture_user}
async def exercise():
 raw=mongomock.MongoClient().fixture;db=DB(raw);limiter=AsyncMock();stamp="2026-12-30T12:00:00Z"
 raw.tasks.insert_many([
 {"id":"t1","user_id":"a","title":"Read chapter","description":"Keep this exact","status":"todo","priority":"high","created_at":stamp},
 {"id":"t2","user_id":"a","title":"Old task","description":"","status":"legacy","created_at":stamp},
 {"id":"t3","user_id":"a","title":"No state","description":"","created_at":stamp},
 {"id":"t4","user_id":"a","title":"Invalid state","description":"","status":{"bad":True},"created_at":stamp},
 {"id":"t1","user_id":"b","title":"OTHER FIXTURE","description":"Other","status":"todo","priority":"low","created_at":stamp},
 {"id":"bad","user_id":"a","title":"","created_at":stamp},
 {"id":"duplicate","user_id":"a","title":"First","created_at":stamp},
 {"id":"duplicate","user_id":"a","title":"Second","created_at":stamp},
 ])
 app=FastAPI();app.include_router(module.create_task_board_router(db,auth,limiter,lambda:stamp),prefix="/api")
 async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as c:
  board="/api/tasks/board";a={"x-fixture-user":"a"};b={"x-fixture-user":"b"};path="/api/tasks/t1/status"
  assert (await c.get(board)).status_code==401
  res=await c.get(board,headers=a);d=res.json();assert res.headers["cache-control"]=="no-store" and d["schema"]==1 and not d["has_more"] and d["invalid_count"]==3
  items={t["id"]:t for t in d["items"]};assert set(items)=={"t1","t2","t3","t4"};assert items["t2"]["status"]=="legacy" and items["t3"]["status"] is None and items["t4"]["status_editable"] is False
  assert "OTHER FIXTURE" not in res.text and 'user_id' not in res.text;limiter.assert_awaited_with("task_board:a",max_per_min=30)
  assert (await c.get(board,headers={"x-fixture-user":"empty"})).json()["items"]==[]
  # Check valid same-account receipt and exact preservation of unrelated fields.
  res=await c.patch(path,headers=a,json={"expected_status":"todo","status":"doing"});assert res.status_code==200 and res.json()["status"]=="doing" and res.headers["cache-control"]=="no-store"
  assert raw.tasks.find_one({"user_id":"a","id":"t1"})["description"]=="Keep this exact" and raw.tasks.find_one({"user_id":"b","id":"t1"})["status"]=="todo"
  assert (await c.patch(path,headers=a,json={"expected_status":"todo","status":"done"})).status_code==409
  for body in ({"status":"invented","expected_status":"doing"},{"status":"done"},{"status":"done","expected_status":"doing","title":"unexpected"}):assert (await c.patch(path,headers=a,json=body)).status_code==422
  res=await c.patch("/api/tasks/t3/status",headers=a,json={"expected_status":None,"status":"todo"});assert res.status_code==200 and res.json()["status"]=="todo"
  db.tasks.fail_readback=True;res=await c.patch(path,headers=a,json={"expected_status":"doing","status":"done"});assert res.status_code==503;db.tasks.fail_readback=False
  assert (await c.delete("/api/tasks/duplicate/board",headers=a)).status_code==409
  res=await c.delete("/api/tasks/t1/board",headers=b);assert res.status_code==200 and res.json()=={"ok":True,"id":"t1"};assert raw.tasks.find_one({"id":"t1","user_id":"a"}) is not None
  raw.tasks.insert_many([{"id":f"cap{i}","title":"Task","description":"","status":"todo","user_id":"many","created_at":stamp} for i in range(201)])
  d=(await c.get(board,headers={"x-fixture-user":"many"})).json();assert d["has_more"] and len(d["items"])==200 and d["invalid_count"]==0
 for body in ({"title":" "},{"title":"x"*501},{"title":"x","description":"y"*8001},{"title":"x","status":"unknown"},{"title":"x","priority":"wild"}):
  try:entry.TaskReq(**body);raise AssertionError("invalid task allowed")
  except ValidationError:pass
 assert entry.TaskReq(title="  Read file  ").title=="Read file"
 # Execute the exact shared receipt helper from the active server without
 # importing the application or opening its actual database connections.
 parsed=ast.parse((root/"server.py").read_text())
 helper=next(n for n in parsed.body if isinstance(n,ast.AsyncFunctionDef) and n.name=="update_for_user")
 raw.tasks.insert_many([{"id":"receipt","user_id":"a","title":"A","status":"todo"},{"id":"receipt","user_id":"b","title":"B","status":"todo"}])
 class ReceiptCollection:
  async def update_one(self,q,p):assert q["user_id"]=="b";return raw.tasks.update_one(q,p)
  async def find_one(self,q,p):assert q["user_id"]=="b";return raw.tasks.find_one(q,p)
 ns={"db":{"tasks":ReceiptCollection()},"now_iso":lambda:stamp,"HTTPException":HTTPException}
 exec(compile(ast.Module(body=[helper],type_ignores=[]),"server.py:exact_update_for_user","exec"),ns)
 got=await ns["update_for_user"]("tasks","b","receipt",{"status":"done"})
 assert got["title"]=="B" and got["status"]=="done" and raw.tasks.find_one({"id":"receipt","user_id":"a"})["status"]=="todo"
 print("PASS task board isolated ASGI: scope, no-store/rate, 200 cap, malformed/legacy/duplicate visibility, narrow CAS receipt and stale rejection, unknown null recovery, confirmed deletion, input bounds, exact active scoped receipt helper; no live backend")
def test_task_board_contract():asyncio.run(exercise())
if __name__=="__main__":asyncio.run(exercise())
