"""Isolated ASGI contract for manual watchlist; synthetic titles only."""
import asyncio
import uuid
from unittest.mock import AsyncMock
import pytest
from fastapi import FastAPI
import httpx
import mongomock
from test_photo_library_contract import Collection, auth, A, B
from routers.watchlist_board import create_watchlist_router

URL="/api/watchlist/board"
def fixture(persistent=True):
    coll=mongomock.MongoClient().fixture.watchlist
    adapter=Collection(coll)
    app=FastAPI()
    app.include_router(create_watchlist_router({"watchlist_board":adapter},auth,AsyncMock(),persistent=persistent),prefix="/api")
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture"),coll,adapter

def row():
    return {"id":str(uuid.uuid4()),"title":"Synthetic film","kind":"film","status":"planned","year":"2027","service":"Manual note","notes":"Local test"}

def request(items,rev=0):
    return {"operation_id":str(uuid.uuid4()),"revision":rev,"items":items}

@pytest.mark.asyncio
async def test_create_retry_owner_and_update():
    c,db,adapter=fixture()
    async with c:
        assert (await c.get(URL)).status_code==401
        assert (await c.get(URL,headers=A)).json()["items"]==[]
        r=row();req=request([r]);adapter.fail="after"
        saved=await c.put(URL,headers=A,json=req)
        assert saved.status_code==200,saved.text
        assert saved.json()=={"schema":1,"persistent":True,**req,"revision":1}
        assert saved.headers["Cache-Control"]=="no-store"
        assert (await c.put(URL,headers=A,json=req)).json()==saved.json()
        assert (await c.get(URL,headers=B)).json()["items"]==[]
        revised=request([{**r,"status":"watched"}],1)
        assert (await c.put(URL,headers=A,json=revised)).json()["items"]==revised["items"]
        assert (await c.put(URL,headers=A,json=req)).status_code==409
        assert (await c.put(URL,headers=A,json=request([],2))).json()["items"]==[]
        assert db.count_documents({})==1

@pytest.mark.asyncio
async def test_conflicting_writes_and_duplicate_entries():
    c,db,adapter=fixture()
    async with c:
        a,b=request([row()]),request([row()])
        values=await asyncio.gather(c.put(URL,headers=A,json=a),c.put(URL,headers=A,json=b))
        assert sorted(x.status_code for x in values)==[200,409]
        r=row()
        assert (await c.put(URL,headers=A,json=request([r,r],1))).status_code==422
        assert (await c.put(URL,headers=A,json=request([{**r,"title":" "}],1))).status_code==422
        assert (await c.put(URL,headers=A,json=request([{**r,"year":"TBA"}],1))).status_code==422
        assert db.count_documents({})==1

@pytest.mark.asyncio
async def test_mock_and_unconfirmed_storage():
    c,db,adapter=fixture(False)
    async with c:
        assert (await c.get(URL,headers=A)).status_code==503
        assert (await c.put(URL,headers=A,json=request([row()]))).status_code==503
        assert db.count_documents({})==0
    c,db,adapter=fixture()
    async with c:
        req=request([row()]);adapter.fail="before"
        assert (await c.put(URL,headers=A,json=req)).status_code==409
        assert (await c.put(URL,headers=A,json=req)).status_code==200
        db.update_one({},{"$set":{"items":[{"invalid":True}]}})
        assert (await c.get(URL,headers=A)).status_code==503
        assert (await c.put(URL,headers=A,json=request([],1))).status_code==503
        assert db.find_one()["items"]==[{"invalid":True}]
