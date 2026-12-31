"""Exact selected Edge route, synthetic stream, no real online provider."""
import ast
import asyncio
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import APIRouter, FastAPI, Header, HTTPException
from routers import edge_speech as m

PATH="/api/ai/tts-edge"
MP3=b"ID3"+bytes(160)


def test_active_server_mounts_exact_factory_once():
    tree=ast.parse((Path(__file__).resolve().parents[1]/"server.py").read_text())
    matches=[n for n in tree.body if isinstance(n,ast.Expr) and isinstance(n.value,ast.Call)
             and ast.unparse(n.value.func)=="api.include_router" and n.value.args
             and isinstance(n.value.args[0],ast.Call) and ast.unparse(n.value.args[0].func)=="create_edge_speech_router"]
    assert len(matches)==1
    assert [ast.unparse(a) for a in matches[0].value.args[0].args]==["get_current_user","rate_limit"]
    assert any(isinstance(n,ast.Expr) and isinstance(n.value,ast.Call) and ast.unparse(n.value)=="app.include_router(api)"
               and n.lineno>matches[0].lineno for n in tree.body)


class Fixture:
    def __init__(self,**kw):
        self.calls=[];self.closed=0;self.rate=AsyncMock();self.block=False;self.fail=False
        self.started=asyncio.Event();self.gate=asyncio.Event()
        self.chunks=[{"type":"WordBoundary"},{"type":"audio","data":MP3[:48]},{"type":"audio","data":MP3[48:]}]

        async def auth(x_fixture_account:str=Header(default="")):
            if not x_fixture_account:raise HTTPException(401,"Fixture account required")
            return {"id":x_fixture_account}

        async def stream():
            try:
                self.started.set()
                if self.block:await self.gate.wait()
                if self.fail:raise RuntimeError("private provider fixture detail")
                for chunk in self.chunks:yield chunk
            finally:self.closed+=1

        def communicate(text,voice,*,rate,pitch):
            self.calls.append((text,voice,rate,pitch))
            class Fake:
                def stream(self):return stream()
            return Fake()
        cfg=dict(timeout_s=1,package_present=lambda:True,communicate=communicate);cfg.update(kw)
        api=APIRouter(prefix="/api");api.include_router(m.create_edge_speech_router(auth,self.rate,**cfg))
        app=FastAPI();app.include_router(api)
        self.client=httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture")

    async def post(self,data=None,account="a"):
        return await self.client.post(PATH,headers={"x-fixture-account":account},
          json={"text":"Synthetic speech sample","voice":"en-GB-RyanNeural","rate":"-25%"} if data is None else data)
    async def status(self,account="a"):
        return await self.client.get(PATH+"/status",headers={"x-fixture-account":account})
    async def close(self):
        self.gate.set();await self.client.aclose()


def test_auth_status_exact_voice_speed_and_no_cache():
    async def run():
        f=Fixture()
        try:
            assert (await f.post(account="")).status_code==401
            assert (await f.status("")).status_code==401 and not f.calls
            s=(await f.status()).json();assert s["status"]=="configured" and not s["online_service_verified"]
            assert s["rate_supported"] and not s["pitch_supported"] and not f.calls
            r=await f.post();assert r.status_code==200 and r.content==MP3
            assert r.headers["x-voice-used"]=="en-GB-RyanNeural" and r.headers["x-tts-provider"]=="edge"
            assert r.headers["cache-control"]=="no-store" and r.headers["content-type"]=="audio/mpeg"
            assert f.calls==[("Synthetic speech sample","en-GB-RyanNeural","-25%","+0Hz")]
            f.rate.assert_awaited_once_with("tts_edge:a",max_per_min=60)
            r=await f.post({"text":"Another fixture","rate":"+30%","voice":"en-US-AvaNeural"},account="b")
            assert r.status_code==200 and len(f.calls)==2 and f.closed==2
            assert f.calls[-1]==("Another fixture","en-US-AvaNeural","+30%","+0Hz")
            assert f.rate.await_args.args==("tts_edge:b",)
        finally:await f.close()
    asyncio.run(run())


@pytest.mark.parametrize("body",[
    {"text":" "},{"text":"x"*5001},{"text":"x","rate":"+101%"},{"text":"x","rate":"-51%"},
    {"text":"x","rate":"30%"},{"text":"x","rate":1.2},{"text":"x","voice":"unknown"},
    {"text":"x","pitch":"+20Hz"},{"text":"x","unexpected":True},
])
def test_invalid_inputs_zero_calls(body):
    async def run():
        f=Fixture()
        try:
            assert (await f.post(body)).status_code==422 and not f.calls
            assert f.rate.await_count==0
        finally:await f.close()
    asyncio.run(run())


@pytest.mark.parametrize("cfg",[{"timeout_s":"bad"},{"package_present":lambda:False}])
def test_unconfigured_no_online_calls(cfg):
    async def run():
        f=Fixture(**cfg)
        try:
            assert (await f.status()).json()["status"]=="unavailable"
            assert (await f.post()).status_code==503 and not f.calls
        finally:await f.close()
    asyncio.run(run())


@pytest.mark.parametrize("chunks",[
    [],[{"type":"WordBoundary"}],[{"type":"audio","data":b"ID3"}],
    [{"type":"audio","data":b"non-audio fixture"*20}],[{"type":"audio","data":"invalid"}],[None],
])
def test_malformed_or_empty_stream_fails_and_closes(chunks):
    async def run():
        f=Fixture();f.chunks=chunks
        try:
            assert (await f.post()).status_code==502 and len(f.calls)==1 and f.closed==1
        finally:await f.close()
    asyncio.run(run())


def test_cap_and_provider_failure_are_fixed_and_release_slot(monkeypatch,caplog):
    async def run():
        f=Fixture();monkeypatch.setattr(m,"MAX_AUDIO_BYTES",200)
        try:
            f.chunks=[{"type":"audio","data":MP3},{"type":"audio","data":bytes(80)}]
            assert (await f.post()).status_code==502 and f.closed==1
            f.fail=True
            r=await f.post();assert r.status_code==502 and "private provider" not in r.text and f.closed==2
            assert "private provider" not in caplog.text
            f.fail=False;f.chunks=[{"type":"audio","data":MP3}]
            assert (await f.post()).status_code==200 and f.closed==3
        finally:await f.close()
    asyncio.run(run())


@pytest.mark.parametrize("cancel_request",[False,True])
def test_stream_timeout_or_cancel_closes_and_busy_refuses_parallel(cancel_request):
    async def run():
        f=Fixture(timeout_s=.08);f.block=True
        try:
            first=asyncio.create_task(f.post())
            await asyncio.wait_for(f.started.wait(),timeout=1)
            assert (await f.status()).json()["status"]=="busy"
            assert (await f.post(account="b")).status_code==503 and len(f.calls)==1
            if cancel_request:
                first.cancel()
                with pytest.raises(asyncio.CancelledError):await first
            else:assert (await first).status_code==504
            assert f.closed==1
            f.block=False
            assert (await f.post()).status_code==200 and f.closed==2
        finally:await f.close()
    asyncio.run(run())


def test_account_rate_limit_precedes_online_call():
    async def run():
        f=Fixture();f.rate.side_effect=HTTPException(429,"Fixture limit")
        try:
            assert (await f.post()).status_code==429 and not f.calls
        finally:await f.close()
    asyncio.run(run())
