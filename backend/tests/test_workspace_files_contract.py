"""Exact workspace routes, with a private in-memory Mongo emulation."""
import asyncio
import base64
import hashlib
import importlib.util
import uuid
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
from fastapi import FastAPI, Header, HTTPException

BASE=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("workspace_file_contract",BASE/"routers"/"workspace_files.py")
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class Cursor:
    def __init__(self,cursor):self.cursor=cursor
    def sort(self,keys):self.cursor=self.cursor.sort(keys);return self
    def skip(self,offset):self.cursor=self.cursor.skip(offset);return self
    async def to_list(self,n):return list(self.cursor.limit(n))

class Adapter:
    def __init__(self,collection):self.collection=collection;self.failure=None
    def find(self,query,projection):
        assert query.get("user_id") in ("a","b","p")
        return Cursor(self.collection.find(query,projection))
    async def find_one(self,query,projection=None):
        assert query.get("user_id") in ("a","b","p")
        return self.collection.find_one(query,projection)
    async def update_one(self,query,update,upsert=False):
        assert query.get("user_id") in ("a","b","p") and list(update)==["$setOnInsert"]
        failure=self.failure;self.failure=None
        if failure=="before":raise RuntimeError("mock disconnect")
        result=self.collection.update_one(query,update,upsert=upsert)
        if failure=="after":raise RuntimeError("mock receipt lost")
        return result


def payload(name,data=None,parent="root",operation=None):
    result={"operation_id":str(operation or uuid.uuid4()),"name":name,"parent":parent,"type":"folder" if data is None else "file"}
    if data is not None:result.update(content_base64=base64.b64encode(data).decode("ascii"),media_type="application/octet-stream")
    return result


async def exercise(mongomock):
    db=mongomock.MongoClient()["private_fixture"]
    collection=Adapter(db.files)
    limit=AsyncMock()
    async def auth(x_fixture_user:str=Header(default="")):
        if not x_fixture_user:raise HTTPException(401,"Missing fixture auth")
        return {"id":x_fixture_user}
    app=FastAPI()
    app.include_router(mod.create_workspace_files_router({"files":collection},auth,limit),prefix="/api")
    a={"x-fixture-user":"a"};b={"x-fixture-user":"b"};p={"x-fixture-user":"p"}
    path="/api/workspace-files"
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as client:
        assert (await client.get(path)).status_code==401
        assert not db.files.count_documents({})
        assert (await client.get(path,headers=a)).json()["items"]==[]
        folder=(await client.post(path,headers=a,json=payload("Reports"))).json()["entry"]
        assert folder["type"]=="folder" and folder["size"] is None
        assert (await client.get(path,headers=b,params={"parent":folder["id"]})).status_code==404
        assert (await client.post(path,headers=b,json=payload("Not yours",b"x",folder["id"]))).status_code==404
        # Binary, including NULL and every possible byte: confirmed write + byte roundtrip.
        data=bytes(range(256))*5+b"\x00fixture"
        req=payload("evidence.bin",data,folder["id"])
        collection.failure="after"
        r=await client.post(path,headers=a,json=req)
        assert r.status_code==200,r.text
        assert r.headers.get("Cache-Control")=="no-store"
        receipt=r.json();entry=receipt["entry"]
        assert receipt["stored"] is True and receipt["operation_id"]==req["operation_id"]
        assert entry["sha256"]==hashlib.sha256(data).hexdigest() and entry["size"]==len(data)
        fid=entry["id"]
        # Replaying an interrupted receipt is idempotent: same exact ID, one record.
        retries=await asyncio.gather(*(client.post(path,headers=a,json=req) for _ in range(5)))
        assert all(x.status_code==200 and x.json()["entry"]["id"]==fid for x in retries)
        assert db.files.count_documents({"user_id":"a","id":fid})==1
        conflict=await client.post(path,headers=a,json=payload("evidence.bin",b"different",folder["id"],req["operation_id"]))
        assert conflict.status_code==409
        # Same filename with different operation creates another record, never overwrites.
        duplicate=(await client.post(path,headers=a,json=payload("evidence.bin",b"other",folder["id"]))).json()["entry"]
        assert duplicate["id"]!=fid
        listed=await client.get(path,headers=a,params={"parent":folder["id"]})
        assert listed.headers.get("Cache-Control")=="no-store"
        assert len(listed.json()["items"])==2 and "content_base64" not in listed.text and "user_id" not in listed.text
        download=await client.get(path+"/"+fid+"/download",headers=a)
        assert download.headers.get("Cache-Control")=="no-store"
        assert download.status_code==200 and base64.b64decode(download.json()["content_base64"])==data
        assert (await client.get(path+"/"+fid+"/download",headers=b)).status_code==404
        assert (await client.get(path+"/"+folder["id"]+"/download",headers=a)).status_code==409
        assert (await client.get(path,headers=b)).json()["items"]==[]
        # Explicit zero-length upload, not inferred empty metadata.
        empty=(await client.post(path,headers=a,json=payload("empty.txt",b""))).json()["entry"]
        r=await client.get(path+"/"+empty["id"]+"/download",headers=a)
        assert r.json()["size"]==0 and r.json()["sha256"]==hashlib.sha256(b"").hexdigest()
        # Legacy records remain readable as actual stored UTF-8, not made-up file bytes.
        db.files.insert_many([
            {"id":"legacy","user_id":"a","type":"file","name":"old.txt","content":"Hello नमस्ते","size":5},
            {"id":"metadata","user_id":"a","type":"file","name":"metadata.pdf","parent":"root","content":"","size":23},
        ])
        legacy=(await client.get(path+"/legacy/download",headers=a)).json()
        assert base64.b64decode(legacy["content_base64"])=="Hello नमस्ते".encode()
        assert legacy["storage"]=="legacy-text" and legacy["size"]==len("Hello नमस्ते".encode())
        assert (await client.get(path+"/metadata/download",headers=a)).status_code==409
        root=(await client.get(path,headers=a)).json()
        assert any(x["id"]=="legacy" and x["size"] is None for x in root["items"])
        # Private synthetic corruption, no live mutations: digest guard rejects.
        db.files.update_one({"id":fid},{"$set":{"content_base64":base64.b64encode(b"changed").decode()}})
        assert (await client.get(path+"/"+fid+"/download",headers=a)).status_code==409
        # Input validation and size bound. No path lookup or writes on invalid request.
        n=db.files.count_documents({})
        for name in ["../escape","bad/name","bad\\name",".."," control ","a\x00b"]:
            assert (await client.post(path,headers=a,json=payload(name,b"x"))).status_code==422
        malformed=payload("invalid.bin",b"x");malformed["content_base64"]="!!"
        assert (await client.post(path,headers=a,json=malformed)).status_code==422
        collection.failure="before"
        doomed=await client.post(path,headers=a,json=payload("unconfirmed.bin",b"x"))
        assert doomed.status_code==503 and db.files.count_documents({})==n
        exact=bytes(mod.MAX_FILE_BYTES)
        assert len(mod._decode_payload(base64.b64encode(exact).decode()))==mod.MAX_FILE_BYTES
        maximum=(await client.post(path,headers=a,json=payload("maximum.bin",exact))).json()["entry"]
        assert maximum["size"]==mod.MAX_FILE_BYTES
        max_download=await client.get(path+"/"+maximum["id"]+"/download",headers=a)
        assert max_download.status_code==200 and base64.b64decode(max_download.json()["content_base64"])==exact
        too_large=payload("too-large.bin",exact+b"x")
        assert (await client.post(path,headers=a,json=too_large)).status_code==413
        # Account-scoped paginated metadata.
        db.files.insert_many([{"id":f"page-{i:03}","user_id":"p","name":f"file-{i:03}","type":"file","parent":"root","content":"private"} for i in range(101)])
        page=(await client.get(path,headers=p)).json()
        assert len(page["items"])==100 and page["next_offset"]==100
        page2=(await client.get(path,headers=p,params={"offset":100})).json()
        assert len(page2["items"])==1 and page2["next_offset"] is None
        assert page2["items"][0]["id"] not in {row["id"] for row in page["items"]}
    assert (BASE/"server.py").read_text().count('app.include_router(create_workspace_files_router(db, get_current_user, rate_limit), prefix="/api")')==1
    print("PASS: authenticated virtual file route; binary/zero/legacy roundtrip, receipt-loss retry, duplicate names and operation conflict, isolated folders/downloads, malformed/path/name/size validation, corrupt data/unconfirmed write, metadata-only pagination; mongomock 4.3.0, not production.")

def test_workspace_files_contract():
    import pytest
    mongomock=pytest.importorskip("mongomock")
    asyncio.run(exercise(mongomock))

if __name__=="__main__":
    import mongomock
    asyncio.run(exercise(mongomock))
