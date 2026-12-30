"""Photo-library exact ASGI contract with benign generated raster fixtures."""
import ast
import asyncio
import base64
import hashlib
from io import BytesIO
from pathlib import Path
import sys
import uuid
from unittest.mock import AsyncMock

import httpx
import mongomock
import pytest
from fastapi import FastAPI, Header, HTTPException
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from routers.photo_library import create_photo_library_router, verified_raster, MAX_BYTES, PAGE


class Cursor:
    def __init__(self, cur):self.cur=cur
    def sort(self, keys):self.cur=self.cur.sort(keys);return self
    def skip(self, offset):self.cur=self.cur.skip(offset);return self
    def limit(self, size):self.cur=self.cur.limit(size);return self
    async def to_list(self, length):return list(self.cur.limit(length))


class Collection:
    def __init__(self, raw):self.raw=raw;self.fail=None
    async def find_one(self, q, p=None):
        assert q.get("user_id") in ("a","b")
        return self.raw.find_one(q,p)
    def find(self,q,p):
        assert q.get("user_id") in ("a","b") and "content_base64" not in p
        return Cursor(self.raw.find(q,p))
    async def update_one(self,q,u,upsert=False):
        assert q.get("user_id") in ("a","b")
        failure,self.fail=self.fail,None
        if failure=="before":raise RuntimeError("fixture disconnection")
        result=self.raw.update_one(q,u,upsert=upsert)
        if failure=="after":raise RuntimeError("fixture lost acknowledgement")
        return result


async def auth(x_fixture_user:str=Header(default="")):
    if not x_fixture_user:raise HTTPException(401)
    return {"id":x_fixture_user}


def raster(fmt="PNG",w=32,h=24,color=(21,53,92)):
    b=BytesIO();Image.new("RGB",(w,h),color).save(b,format=fmt);return b.getvalue()


def upload(data, name="fixture.png",mime="image/png",op=None):
    return {"operation_id":str(op or uuid.uuid4()),"name":name,"mime":mime,
            "sha256":hashlib.sha256(data).hexdigest(),"content_base64":base64.b64encode(data).decode()}


def client_for(persistent=True):
    db=mongomock.MongoClient()["fixture"]
    collection=Collection(db.photos)
    limiter=AsyncMock();app=FastAPI()
    app.include_router(create_photo_library_router({"photo_library":collection},auth,limiter,persistent=persistent),prefix="/api")
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture"),db.photos,collection,limiter


A={"x-fixture-user":"a"};B={"x-fixture-user":"b"};URL="/api/photos/library"


@pytest.mark.asyncio
async def test_upload_exact_bytes_receipt_retry_scoping_and_thumbnail():
    c,db,adapter,limit=client_for()
    async with c:
        assert (await c.get(URL)).status_code==401
        initial=await c.get(URL,headers=A)
        assert initial.json()["items"]==[] and initial.json()["persistent"] is True
        data=raster();req=upload(data)
        adapter.fail="after"
        r=await c.post(URL,headers=A,json=req)
        assert r.status_code==200,r.text
        meta=r.json()["entry"];ident=meta["id"]
        assert r.headers["Cache-Control"]=="no-store" and r.json()["operation_id"]==req["operation_id"]
        assert (meta["width"],meta["height"],meta["size"],meta["sha256"],meta["favorite"])==(32,24,len(data),req["sha256"],False)
        assert "content_base64" not in r.text and "user_id" not in r.text
        thumb=base64.b64decode(meta["thumbnail_b64"])
        assert hashlib.sha256(thumb).hexdigest()==meta["thumbnail_sha256"]
        with Image.open(BytesIO(thumb)) as im:
            assert im.format=="JPEG" and im.size==(32,24) and not im.getexif()
        asset=await c.get(URL+"/"+ident,headers=A)
        assert base64.b64decode(asset.json()["content_base64"])==data
        assert (await c.get(URL+"/"+ident,headers=B)).status_code==404
        assert (await c.get(URL,headers=B)).json()["items"]==[]
        same=await asyncio.gather(*(c.post(URL,headers=A,json=req) for _ in range(4)))
        assert all(x.status_code==200 and x.json()["entry"]["id"]==ident for x in same)
        assert db.count_documents({})==1
        conflict=upload(raster(color=(2,4,6)), op=req["operation_id"])
        assert (await c.post(URL,headers=A,json=conflict)).status_code==409
        independent=await c.post(URL,headers=B,json=req)
        assert independent.status_code==200 and independent.json()["entry"]["id"]!=ident
        assert limit.await_count>5


@pytest.mark.asyncio
async def test_persistent_refusal_and_validation_only_benign_fixtures():
    c,db,adapter,_=client_for(False)
    async with c:
        assert (await c.get(URL,headers=A)).status_code==503
        assert (await c.post(URL,headers=A,json=upload(raster()))).status_code==503
        assert db.count_documents({})==0
    c,db,adapter,_=client_for()
    async with c:
        for fmt,mime in [("JPEG","image/jpeg"),("WEBP","image/webp")]:
            req=upload(raster(fmt),f"sample.{fmt.lower()}",mime)
            assert (await c.post(URL,headers=A,json=req)).status_code==200
        data=raster();req=upload(data)
        for invalid in [upload(data,"bad/name.png"),upload(data,mime="image/jpeg"),upload(b"plain text"),
                        {**req,"sha256":"0"*64},{**req,"operation_id":"not-a-uuid"},
                        {**req,"mime":"image/svg+xml"},{**req,"content_base64":"bad!"},
                        {**req,"content_base64":"A"*(4*((MAX_BYTES+2)//3)+4)}]:
            assert (await c.post(URL,headers=A,json=invalid)).status_code==422
        output=BytesIO();Image.new("RGB",(16,16)).save(output,format="PNG",save_all=True,append_images=[Image.new("RGB",(16,16),"red")],duration=100)
        invalid=upload(output.getvalue())
        assert (await c.post(URL,headers=A,json=invalid)).status_code==422
        assert db.count_documents({})==2
        adapter.fail="before"
        pending=upload(data)
        assert (await c.post(URL,headers=A,json=pending)).status_code==503
        assert (await c.post(URL,headers=A,json=pending)).status_code==200


@pytest.mark.asyncio
async def test_real_favorites_search_recent_and_confirmed_delete_tombstone():
    c,db,adapter,_=client_for()
    async with c:
        req=upload(raster(),"blue.fixture.png");other=upload(raster(color=(7,8,9)),"other.png")
        one=(await c.post(URL,headers=A,json=req)).json()["entry"]
        two=(await c.post(URL,headers=A,json=other)).json()["entry"]
        ident=one["id"];path=URL+"/"+ident
        fav={"expected":False,"favorite":True,"sha256":one["sha256"]}
        assert (await c.patch(path+"/favorite",headers=B,json=fav)).status_code==404
        adapter.fail="after"
        r=await c.patch(path+"/favorite",headers=A,json=fav)
        assert r.status_code==200 and r.json()["entry"]["favorite"] is True
        assert (await c.patch(path+"/favorite",headers=A,json=fav)).status_code==200
        f=(await c.get(URL,headers=A,params={"favorite":"true"})).json()
        assert [x["id"] for x in f["items"]]==[ident]
        assert [x["id"] for x in (await c.get(URL,headers=A,params={"search":".fixture"})).json()["items"]]==[ident]
        assert (await c.get(URL,headers=A,params={"search":"[fixture]"})).json()["items"]==[]
        db.update_one({"id":two["id"]},{"$set":{"added_at":"2020-01-01T00:00:00+00:00"}})
        assert [x["id"] for x in (await c.get(URL,headers=A,params={"recent":"true"})).json()["items"]]==[ident]
        assert (await c.request("DELETE",path,headers=B,json={"sha256":one["sha256"]})).status_code==404
        assert (await c.request("DELETE",path,headers=A,json={"sha256":"0"*64})).status_code==404
        adapter.fail="after"
        result=await c.request("DELETE",path,headers=A,json={"sha256":one["sha256"]})
        assert result.status_code==200 and result.json()["deleted"] is True
        row=db.find_one({"id":ident})
        assert row["deleted"] is True and "content_base64" not in row and "thumbnail_b64" not in row and "name" not in row
        assert (await c.get(path,headers=A)).status_code==404
        assert (await c.post(URL,headers=A,json=req)).status_code==410
        assert (await c.request("DELETE",path,headers=A,json={"sha256":one["sha256"]})).status_code==200
        assert [x["id"] for x in (await c.get(URL,headers=A)).json()["items"]]==[two["id"]]


@pytest.mark.asyncio
async def test_pagination_partial_invalid_and_integrity_without_original_leak():
    c,db,_,_=client_for()
    async with c:
        row=(await c.post(URL,headers=A,json=upload(raster()))).json()["entry"]
        raw=db.find_one({"id":row["id"]})
        for i in range(PAGE+2):
            ident=str(uuid.uuid4());op=str(uuid.uuid4());entry={**raw,"_id":ident,"id":ident,"operation_id":op,"name":f"sample-{i}.png"}
            db.insert_one(entry)
        db.update_one({"id":row["id"]},{"$set":{"thumbnail_sha256":"0"*64}})
        first=(await c.get(URL,headers=A)).json()
        assert first["has_more"] is True and first["next_offset"]==PAGE and first["limit"]==PAGE
        second=(await c.get(URL,headers=A,params={"offset":PAGE})).json()
        assert not second["has_more"] and second["next_offset"] is None
        assert first["invalid_count"]+second["invalid_count"]==1
        ids=[x["id"] for x in first["items"]+second["items"]]
        assert len(ids)==len(set(ids))==PAGE+2
        ident=ids[0];db.update_one({"id":ident},{"$set":{"content_base64":base64.b64encode(raster(color=(1,2,3))).decode()}})
        assert (await c.get(URL+"/"+ident,headers=A)).status_code==409
        assert (await c.get(URL,headers=A,params={"offset":-1})).status_code==422
        assert (await c.get(URL,headers=B)).json()["items"]==[]


def test_oriented_dimensions_and_no_exif_in_thumbnail():
    out=BytesIO();img=Image.new("RGB",(40,20),"blue");exif=img.getexif();exif[274]=6;exif[271]="Fixture camera"
    img.save(out,format="JPEG",exif=exif)
    result=verified_raster(out.getvalue(),"image/jpeg")
    assert (result["width"],result["height"])==(20,40)
    with Image.open(BytesIO(base64.b64decode(result["thumbnail_b64"]))) as thumb:
        assert thumb.size==(20,40) and not thumb.getexif()


def test_active_server_registration():
    path=Path(__file__).resolve().parents[1]/"server.py"
    tree=ast.parse(path.read_text())
    calls=[n for n in ast.walk(tree) if isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id=="create_photo_library_router"]
    assert len(calls)==1
    assert any(k.arg=="persistent" and isinstance(k.value,ast.UnaryOp) and isinstance(k.value.op,ast.Not) for k in calls[0].keywords)
