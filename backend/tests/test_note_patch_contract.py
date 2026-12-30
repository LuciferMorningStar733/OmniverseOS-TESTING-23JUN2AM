"""Run exact note PATCH route on an isolated in-memory Mongo adapter."""
import asyncio
import importlib.util
from pathlib import Path
import httpx
import mongomock
from fastapi import FastAPI,Header,HTTPException

spec=importlib.util.spec_from_file_location("note_patch",Path(__file__).resolve().parents[1]/"routers/note_patch.py")
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)

class Adapter:
    def __init__(self,coll):self.coll=coll;self.mismatch=False
    async def update_one(self,query,op):
        assert set(query)=={"id","user_id"} and set(op)=={"$set"}
        return self.coll.update_one(query,op)
    async def find_one(self,query,projection):
        assert set(query)=={"id","user_id"} and projection=={"_id":0}
        doc=self.coll.find_one(query,projection)
        if self.mismatch:
            self.mismatch=False;doc["title"]="conflicting receipt"
        return doc

async def main():
    db=mongomock.MongoClient()["private_fixture"]
    db.notes.insert_many([{"id":"same","user_id":"a","title":"A","content":"original A","color":"cyan"},{"id":"same","user_id":"b","title":"B","content":"original B","color":"red"}])
    adapter=Adapter(db.notes)
    async def auth(x_fixture_user:str=Header(default="")):
        if not x_fixture_user:raise HTTPException(401,"Missing auth")
        return {"id":x_fixture_user}
    app=FastAPI();app.include_router(module.create_note_patch_router({"notes":adapter},auth),prefix="/api")
    a={"x-fixture-user":"a"};b={"x-fixture-user":"b"};c={"x-fixture-user":"c"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture") as client:
        path="/api/notes/same"
        assert (await client.patch(path,json={"title":"x"})).status_code==401
        assert (await client.patch(path,headers=c,json={"title":"x"})).status_code==404
        r=await client.patch(path,headers=a,json={"title":"Alpha"})
        assert r.status_code==200 and r.headers["cache-control"]=="no-store"
        assert r.json()["title"]=="Alpha" and r.json()["content"]=="original A" and r.json()["color"]=="cyan"
        r=await client.patch(path,headers=a,json={"content":"line 1\nline 2 📝","color":"purple"})
        assert r.json()["title"]=="Alpha" and r.json()["content"]=="line 1\nline 2 📝" and r.json()["color"]=="purple"
        r=await client.patch(path,headers=b,json={"content":""})
        assert r.status_code==200 and r.json()["content"]=="" and r.json()["title"]=="B"
        assert db.notes.find_one({"id":"same","user_id":"a"})["content"]=="line 1\nline 2 📝"
        for invalid in ({},{"title":None},{"title":123},{"user_id":"b"},{"title":"x"*2001},{"content":"x"*1048577}):
            assert (await client.patch(path,headers=a,json=invalid)).status_code==422
        adapter.mismatch=True
        assert (await client.patch(path,headers=a,json={"title":"retry me"})).status_code==409
        r=await client.patch(path,headers=a,json={"title":"retry me"})
        assert r.status_code==200 and r.json()["title"]=="retry me"
        await asyncio.gather(client.patch(path,headers=a,json={"title":"Parallel title"}),client.patch(path,headers=a,json={"content":"Parallel body"}))
        final=db.notes.find_one({"id":"same","user_id":"a"})
        assert final["title"]=="Parallel title" and final["content"]=="Parallel body"
    print("PASS authenticated partial patch, preserved fields, same-ID account separation, Unicode/empty, no-store, six invalid edits, conflicting receipt and retry, parallel independent fields.")
if __name__=="__main__":asyncio.run(main())
