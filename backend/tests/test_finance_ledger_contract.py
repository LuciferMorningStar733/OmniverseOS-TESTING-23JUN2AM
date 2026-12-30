"""Execute exact transaction handlers and CRUD helpers in an isolated ASGI fixture."""
import ast
import asyncio
import importlib.util
from pathlib import Path
from datetime import datetime,timezone
import uuid
import httpx, mongomock
from fastapi import FastAPI,APIRouter,Depends,Header,HTTPException
from fastapi.responses import Response as FastAPIResponse

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("transaction_entry",ROOT/"core/transaction_entry.py")
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
class Cursor:
    def __init__(self,cursor): self.cursor=cursor
    def sort(self,*a):self.cursor=self.cursor.sort(*a);return self
    def skip(self,*a):self.cursor=self.cursor.skip(*a);return self
    def limit(self,*a):self.cursor=self.cursor.limit(*a);return self
    async def to_list(self,n):return list(self.cursor)[:n]
class Collection:
    def __init__(self,c):self.c=c
    def find(self,*a):return Cursor(self.c.find(*a))
    async def insert_one(self,*a):return self.c.insert_one(*a)
    async def update_one(self,*a):return self.c.update_one(*a)
    async def find_one(self,*a):return self.c.find_one(*a)
    async def delete_one(self,*a):return self.c.delete_one(*a)
async def auth(x_fixture_user:str=Header(default="")):
    if not x_fixture_user:raise HTTPException(401,"Missing auth")
    return {"id":x_fixture_user}
async def main():
    coll=mongomock.MongoClient().fixture.transactions
    router=APIRouter()
    ns=dict(api=router,Depends=Depends,get_current_user=auth,HTTPException=HTTPException,FastAPIResponse=FastAPIResponse,
        TxnReq=module.TxnReq,db={"transactions":Collection(coll)},uuid=uuid,now_iso=lambda:datetime.now(timezone.utc).isoformat())
    names={"list_for_user","create_for_user","update_for_user","delete_for_user","list_txns","create_txn","update_txn","delete_txn"}
    source=ast.parse((ROOT/"server.py").read_text())
    body=[node for node in source.body if isinstance(node,ast.AsyncFunctionDef) and node.name in names]
    assert {node.name for node in body}==names
    exec(compile(ast.Module(body=body,type_ignores=[]),"exact_transaction_routes","exec"),ns)
    app=FastAPI();app.include_router(router,prefix="/api")
    a={"x-fixture-user":"A"};b={"x-fixture-user":"B"}
    entry={"title":" Tea ","amount":10.01,"category":"food","type":"expense","date":"2026-12-30"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as client:
        path="/api/transactions"
        assert (await client.get(path)).status_code==401
        assert (await client.post(path,json=entry)).status_code==401
        r=await client.post(path,json=entry,headers=a);assert r.status_code==200
        record=r.json();assert record["amount"]==10.01 and record["title"]=="Tea"
        ident=record["id"]
        r=await client.get(path,headers=a);assert r.headers["cache-control"]=="no-store" and r.json()[0]==record
        assert (await client.get(path,headers=b)).json()==[]
        assert (await client.put(path+"/"+ident,json=entry,headers=b)).status_code==404
        assert (await client.delete(path+"/"+ident,headers=b)).status_code==404
        invalid=[{"amount":0},{"amount":-1},{"amount":.001},{"amount":"1.2abc"},{"amount":True},{"amount":"NaN"},
                 {"amount":"1e2"},{"amount":1000000000.01},{"date":"2026-02-29"},{"date":"2026-12-3"},{"type":"other"},{"title":" "},{"category":"x"*81}]
        for patch in invalid:
            r=await client.post(path,headers=a,json={**entry,**patch});assert r.status_code==422,patch
        assert coll.count_documents({})==1
        r=await client.put(path+"/"+ident,headers=a,json={**entry,"amount":.01});assert r.status_code==200 and r.json()["amount"]==.01
        assert (await client.post(path,headers=b,json={**entry,"amount":1000000000})).status_code==200
        # Existing retrieval cap preserved; frontend must report totals unavailable.
        coll.insert_many([{"id":str(i),"user_id":"A","created_at":str(i),**entry} for i in range(201)])
        assert len((await client.get(path,headers=a)).json())==200
        assert len((await client.get(path,headers=b)).json())==1
        assert (await client.delete(path+"/"+ident,headers=a)).json()=={"ok":True}
        assert coll.count_documents({"id":ident,"user_id":"A"})==0
    print("PASS exact transaction CRUD ASGI fixture: scoped records, no-store, 13 invalid mutations, decimal bounds, 200 cap, confirmed delete; no production data.")
if __name__=="__main__":asyncio.run(main())
