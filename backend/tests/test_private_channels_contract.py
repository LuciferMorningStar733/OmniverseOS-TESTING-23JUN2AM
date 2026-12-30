"""Exact isolated ASGI tests; provider fixtures never contact a service."""
import asyncio
import uuid
from unittest.mock import AsyncMock
from types import SimpleNamespace
import httpx
import mongomock
import pytest
from fastapi import FastAPI
from test_photo_library_contract import Collection, auth, A, B
from routers.private_channels import create_private_channels_router, create_channel_completion, PROVIDERS

URL="/api/private/channels"
MODELS={p:"fixture-"+p for p in PROVIDERS}
def fixture(persistent=True,complete=None,timeout=.1):
    db=mongomock.MongoClient().fixture.channels
    adapter=Collection(db)
    responder=complete or AsyncMock(return_value={"state":"responded","answer":"Fixture answer"})
    app=FastAPI()
    app.include_router(create_private_channels_router({"private_channel_entries":adapter},auth,AsyncMock(),responder,MODELS,persistent=persistent,timeout_s=timeout),prefix="/api")
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture"),db,adapter,responder

def note(text="Private fixture note",op=None):return {"text":text,"operation_id":str(op or uuid.uuid4())}
def question(text="Synthetic question",provider="groq",op=None):return {**note(text,op),"provider":provider}

@pytest.mark.asyncio
async def test_private_notes_exact_retry_scope_and_remove():
    c,db,adapter,ai=fixture()
    async with c:
        ch=URL+"/omni-general"
        assert (await c.get(ch)).status_code==401
        assert (await c.get(ch,headers=A)).json()["items"]==[]
        d=note();adapter.fail="after"
        r=await c.post(ch+"/notes",headers=A,json=d)
        assert r.status_code==200,r.text
        row=r.json()["entry"]
        assert row["text"]==d["text"] and row["state"]=="saved" and row["provider"] is None and row["answer"] is None
        assert r.headers["Cache-Control"]=="no-store" and "user_id" not in r.text
        assert (await c.post(ch+"/notes",headers=A,json=d)).json()["entry"]==row
        assert (await c.post(ch+"/notes",headers=A,json={**d,"text":"Different"})).status_code==409
        assert (await c.get(ch,headers=B)).json()["items"]==[]
        assert (await c.get(URL+"/omni-design",headers=A)).json()["items"]==[]
        assert (await c.delete(ch+"/"+row["id"],headers=B)).status_code==404
        assert (await c.delete(URL+"/omni-design/"+row["id"],headers=A)).status_code==404
        assert (await c.delete(ch+"/"+row["id"],headers=A)).json()["removed"] is True
        assert (await c.get(ch,headers=A)).json()["items"]==[]
        assert (await c.post(ch+"/notes",headers=A,json=d)).status_code==409
        tomb=db.find_one();assert tomb["deleted"] is True and "text" not in tomb and "answer" not in tomb
        ai.assert_not_awaited()

@pytest.mark.asyncio
async def test_explicit_ask_idempotency_one_provider_no_history():
    entered=asyncio.Event();release=asyncio.Event()
    async def provider(p,text,ch):
        entered.set();await release.wait();return {"state":"responded","answer":"Only fixture answer"}
    responder=AsyncMock(side_effect=provider);c,db,adapter,ai=fixture(complete=responder,timeout=1)
    async with c:
        ch=URL+"/code-python"
        await c.post(ch+"/notes",headers=A,json=note("Prior note must not be sent"))
        req=question("Only explicit question","deepseek")
        first=asyncio.create_task(c.post(ch+"/ask",headers=A,json=req));await entered.wait()
        again=await c.post(ch+"/ask",headers=A,json=req)
        assert again.json()["entry"]["state"]=="pending"
        release.set();r=await first
        assert r.status_code==200 and r.json()["entry"]["answer"]=="Only fixture answer"
        assert r.json()["entry"]["requested_model"]=="fixture-deepseek"
        assert (await c.post(ch+"/ask",headers=A,json=req)).json()==r.json()
        assert (await c.get(ch,headers=B)).json()["items"]==[]
        ai.assert_awaited_once_with("deepseek","Only explicit question","code-python")
        assert db.count_documents({})==2

@pytest.mark.asyncio
async def test_unknown_ack_does_not_send_ai_and_no_synthetic_failure():
    c,db,adapter,ai=fixture()
    async with c:
        ch=URL+"/cyber-lobby"
        req=question();adapter.fail="after"
        r=await c.post(ch+"/ask",headers=A,json=req);assert r.status_code==200 and r.json()["entry"]["state"]=="pending"
        assert (await c.post(ch+"/ask",headers=A,json=req)).json()["entry"]["state"]=="pending"
        ai.assert_not_awaited()
        ai.return_value={"state":"failed","answer":"invented should not be returned"}
        f=await c.post(ch+"/ask",headers=A,json=question())
        assert f.json()["entry"]["state"]=="failed" and f.json()["entry"]["answer"] is None
        ai.return_value={"state":"partial","answer":"Real partial fixture"}
        assert (await c.post(ch+"/ask",headers=A,json=question())).json()["entry"]["state"]=="partial"
        ai.return_value={"state":"responded","answer":"  "}
        assert (await c.post(ch+"/ask",headers=A,json=question())).json()["entry"]["state"]=="failed"

@pytest.mark.asyncio
async def test_delete_pending_does_not_resurrect_and_timeout():
    entered=asyncio.Event();release=asyncio.Event()
    async def provider(p,text,ch):
        entered.set();await release.wait();return {"state":"responded","answer":"Late answer"}
    c,db,adapter,ai=fixture(complete=AsyncMock(side_effect=provider),timeout=1)
    async with c:
        ch=URL+"/omni-ai-talk";req=question()
        task=asyncio.create_task(c.post(ch+"/ask",headers=A,json=req));await entered.wait()
        pending=(await c.get(ch,headers=A)).json()["items"][0]
        assert (await c.delete(ch+"/"+pending["id"],headers=A)).json()["removed"] is True
        release.set();assert (await task).status_code==409
        assert (await c.get(ch,headers=A)).json()["items"]==[]
        row=db.find_one();assert row["deleted"] and "answer" not in row and "text" not in row
    async def slow(*a):await asyncio.sleep(1)
    c,db,adapter,ai=fixture(complete=AsyncMock(side_effect=slow),timeout=.01)
    async with c:
        r=await c.post(URL+"/omni-general/ask",headers=A,json=question())
        assert r.json()["entry"]["state"]=="timeout" and r.json()["entry"]["answer"] is None

@pytest.mark.asyncio
async def test_paging_validation_and_mock_refusal():
    c,db,adapter,ai=fixture()
    async with c:
        ch=URL+"/omni-general"
        for invalid in [note(" "),note("x"*2001),{"text":"note","operation_id":"bad"}]:
            assert (await c.post(ch+"/notes",headers=A,json=invalid)).status_code==422
        assert (await c.post(ch+"/ask",headers=A,json=question(provider="unknown"))).status_code==422
        assert (await c.get(URL+"/missing",headers=A)).status_code==404
        for n in range(53):assert (await c.post(ch+"/notes",headers=A,json=note(f"Fixture {n}"))).status_code==200
        page=(await c.get(ch,headers=A)).json();assert len(page["items"])==50 and page["next_offset"]==50 and page["has_more"]
        newer={r["id"] for r in page["items"]}
        older=(await c.get(ch+"?offset=50",headers=A)).json();assert len(older["items"])==3 and not older["has_more"] and not newer.intersection(r["id"] for r in older["items"])
        # Corrupt stored metadata is reported as incomplete, not rendered.
        db.update_one({"id":page["items"][0]["id"]},{"$set":{"text":None}})
        p=(await c.get(ch,headers=A)).json();assert p["invalid_count"]==1 and len(p["items"])==49
    c,db,adapter,ai=fixture(False)
    async with c:
        assert (await c.get(ch,headers=A)).status_code==503
        assert (await c.post(ch+"/ask",headers=A,json=question())).status_code==503
        ai.assert_not_awaited()

@pytest.mark.asyncio
async def test_direct_adapter_selected_provider_config_and_partial():
    calls=[]
    class FakeResponse:
        def raise_for_status(self):pass
        def json(self):return {"choices":[{"message":{"content":"Fixture provider answer"},"finish_reason":"length"}]}
    class FakeHttp:
        async def post(self,url,headers,json):
            calls.append((url,json));return FakeResponse()
    class Manager:
        _groq_key="fixture"
        health={p:SimpleNamespace(is_available=lambda:True) for p in PROVIDERS}
        def init(self):pass
        def _has_key(self,p):return p=="groq"
    direct=create_channel_completion(Manager(),MODELS,lambda:FakeHttp(),lambda **kw:kw)
    assert await direct("gemini","Question","omni-general")=={"state":"not_configured"}
    output=await direct("groq","Question","omni-general")
    assert output=={"state":"partial","answer":"Fixture provider answer"}
    assert len(calls)==1 and calls[0][1]["model"]=="fixture-groq" and calls[0][1]["messages"][-1]["content"]=="Question"
    assert calls[0][1]["stream"] is False

@pytest.mark.asyncio
async def test_all_explicit_provider_routes_use_only_the_selected_connector():
    calls=[]
    class FakeResponse:
        def raise_for_status(self):pass
        def json(self):return {"choices":[{"message":{"content":"Fixture answer"},"finish_reason":"stop"}]}
    class FakeHttp:
        async def post(self,url,headers,json):
            calls.append(("http",url,json["model"],json["messages"][-1]["content"]))
            return FakeResponse()
    async def gemini(**kw):
        calls.append(("gemini",kw["model"],kw["contents"],kw["config"]))
        return SimpleNamespace(text="Fixture answer",candidates=[SimpleNamespace(finish_reason=SimpleNamespace(value="STOP"))])
    class Manager:
        _groq_key=_deepseek_key=_cerebras_key="test-only"
        _gemini_client=SimpleNamespace(aio=SimpleNamespace(models=SimpleNamespace(generate_content=gemini)))
        health={p:SimpleNamespace(is_available=lambda:True) for p in PROVIDERS}
        def init(self):pass
        def _has_key(self,p):return True
    direct=create_channel_completion(Manager(),MODELS,lambda:FakeHttp(),lambda **kw:kw)
    for p in PROVIDERS:
        before=len(calls)
        found=await direct(p,"Fixture "+p,"code-rust")
        assert found=={"state":"responded","answer":"Fixture answer"}
        assert len(calls)==before+1
        call=calls[-1]
        if p=="gemini":
            assert call[:3]==("gemini","fixture-gemini","Fixture gemini")
            assert "Rust" in call[3]["system_instruction"]
        else:
            assert call[0]=="http" and p in call[1] and call[2:]==("fixture-"+p,"Fixture "+p)
