"""Run the exact task model/endpoint independently of provider dependencies."""
import ast, asyncio, uuid
from pathlib import Path
from typing import Optional
from fastapi import HTTPException, Depends
from pydantic import BaseModel, Field
class DuplicateKeyError(Exception): pass  # mocked database boundary only
src=Path("backend/server.py").read_text()
tree=ast.parse(src)
parts=[n for n in tree.body if getattr(n,"name",None) in ("TaskReq","create_task")]
assert len(parts)==2
for n in parts:
    if hasattr(n,"decorator_list"):n.decorator_list=[]
class Collection:
    def __init__(self):
        self.records={}; self.lock=asyncio.Lock(); self.fail=False
    async def update_one(self,query,update,upsert=False):
        async with self.lock:
            if not self.fail:
                self.records.setdefault(query["_id"],dict(update["$setOnInsert"]))
    async def find_one(self,query,projection):
        r=self.records.get(query["_id"])
        return {k:v for k,v in r.items() if k!="_id"} if r and r["user_id"]==query["user_id"] else None
class DB:tasks=Collection()
db=DB()
async def get_current_user():return {"id":"fake"}
async def create_for_user(coll,uid,data):
    return {"id":str(uuid.uuid4()),"user_id":uid,**data}
def now_iso():return "2026-12-30T08:37:00"
exec(compile(ast.Module(body=parts,type_ignores=[]),"task-endpoint","exec"),globals())
async def main():
    op=str(uuid.uuid4());req=TaskReq(title="QA-CORTEX",description="one record",operation_id=op)
    results=await asyncio.gather(*[create_task(req,{"id":"u1"}) for _ in range(20)])
    assert len({r["id"] for r in results})==1 and len(db.tasks.records)==1
    assert results[0]["description"]=="one record"
    other=await create_task(req,{"id":"u2"});assert other["id"]!=results[0]["id"]
    sameTitle=await create_task(TaskReq(title=req.title,description=req.description,operation_id=str(uuid.uuid4())),{"id":"u1"})
    assert sameTitle["id"]!=results[0]["id"] and len(db.tasks.records)==3
    try:await create_task(TaskReq(title="different",description=req.description,operation_id=op),{"id":"u1"})
    except HTTPException as e:assert e.status_code==409
    else:raise AssertionError("conflicting operation was accepted")
    try:await create_task(TaskReq(title="x",operation_id="x"*36),{"id":"u1"})
    except HTTPException as e:assert e.status_code==422
    else:raise AssertionError("invalid operation accepted")
    db.tasks.fail=True
    try:await create_task(TaskReq(title="x",operation_id=str(uuid.uuid4())),{"id":"u1"})
    except HTTPException as e:assert e.status_code==503
    else:raise AssertionError("unconfirmed write accepted")
    legacy=await create_task(TaskReq(title="legacy"),{"id":"u1"})
    assert legacy["title"]=="legacy"
    print("PASS exact handler: 20 same-operation concurrent calls one record, distinct operations/users, conflict, invalid operation, missing confirmation, legacy.")
asyncio.run(main())
