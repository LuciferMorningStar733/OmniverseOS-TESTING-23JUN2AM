"""Exact mounted local speech factory with synthetic files, fake engine and WAV fixtures."""
import ast
import asyncio
import io
import threading
import wave
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import APIRouter, FastAPI, Header, HTTPException
from routers import kokoro_speech as m

PATH="/api/ai/tts-kokoro"


def wav_fixture():
    buf=io.BytesIO()
    with wave.open(buf,"wb") as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(24000);w.writeframes(bytes(240))
    return buf.getvalue()


WAV=wav_fixture()


def test_active_server_mounts_exact_factory_once():
    tree=ast.parse((Path(__file__).resolve().parents[1]/"server.py").read_text())
    mounts=[n for n in tree.body if isinstance(n,ast.Expr) and isinstance(n.value,ast.Call)
            and ast.unparse(n.value.func)=="api.include_router" and n.value.args
            and isinstance(n.value.args[0],ast.Call) and ast.unparse(n.value.args[0].func)=="create_kokoro_speech_router"]
    assert len(mounts)==1
    assert [ast.unparse(a) for a in mounts[0].value.args[0].args]==["get_current_user","rate_limit"]
    assert any(isinstance(n,ast.Expr) and isinstance(n.value,ast.Call) and
               ast.unparse(n.value)=="app.include_router(api)" and n.lineno>mounts[0].lineno for n in tree.body)
    assert not any(isinstance(n,ast.AsyncFunctionDef) and n.name in {"ai_tts_kokoro","ai_tts_kokoro_status"} for n in tree.body)


class Fixture:
    def __init__(self,tmp_path,**kw):
        self.model=tmp_path/"synthetic-model.onnx";self.voices=tmp_path/"synthetic-voices.bin"
        self.model.write_bytes(b"fixture model");self.voices.write_bytes(b"fixture voices")
        self.rate=AsyncMock();self.loads=[];self.calls=[];self.engine=object();self.audio=WAV
        self.start=threading.Event();self.release=threading.Event();self.block=False;self.load_fail=False;self.render_fail=False

        async def auth(x_fixture_account:str=Header(default="")):
            if not x_fixture_account:raise HTTPException(401,"Fixture account required")
            return {"id":x_fixture_account}
        def load(model,voices):
            assert model==self.model and voices==self.voices
            self.loads.append((model,voices))
            if self.load_fail:raise RuntimeError("private fixture load detail")
            return self.engine
        def render(engine,text,voice,speed):
            assert engine is self.engine
            self.calls.append((text,voice,speed))
            self.start.set()
            if self.block:
                assert self.release.wait(4),"Fixture worker was not released"
            if self.render_fail:raise RuntimeError("private fixture render detail")
            return self.audio
        cfg=dict(model_path=self.model,voices_path=self.voices,timeout_s=1,packages_present=lambda:True,
                 load_engine=load,render_audio=render);cfg.update(kw)
        api=APIRouter(prefix="/api");api.include_router(m.create_kokoro_speech_router(auth,self.rate,**cfg))
        app=FastAPI();app.include_router(api)
        self.client=httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url="http://fixture")
    async def post(self,data=None,account="a"):
        return await self.client.post(PATH,headers={"x-fixture-account":account},
            json={"text":"Synthetic speech sample","voice":"bm_george","speed":.75} if data is None else data)
    async def status(self,account="a"):
        return await self.client.get(PATH+"/status",headers={"x-fixture-account":account})
    async def close(self):
        self.release.set();await self.client.aclose()


def test_configured_status_lazy_load_and_exact_scoped_output(tmp_path):
    async def run():
        f=Fixture(tmp_path)
        try:
            assert (await f.status("")).status_code==401
            assert (await f.post(account="")).status_code==401 and not f.calls
            s=await f.status();assert s.json()["status"]=="configured" and not f.loads
            assert str(f.model) not in s.text
            r=await f.post();assert r.status_code==200 and r.content==WAV
            assert r.headers["x-tts-provider"]=="kokoro" and r.headers["x-voice-used"]=="bm_george"
            assert r.headers["cache-control"]=="no-store" and r.headers["content-type"]=="audio/wav"
            assert f.calls==[("Synthetic speech sample","bm_george",.75)]
            f.rate.assert_awaited_once_with("tts_kokoro:a",max_per_min=60)
            r=await f.post(account="b");assert r.status_code==200 and len(f.calls)==2 and len(f.loads)==1
            assert f.rate.await_args.args==("tts_kokoro:b",)
            assert (await f.status()).json()["status"]=="loaded"
        finally:await f.close()
    asyncio.run(run())


@pytest.mark.parametrize("config",["missing-model","empty-voices","missing-package","bad-timeout"])
def test_unconfigured_never_loads_or_renders(tmp_path,config):
    async def run():
        kw={"packages_present":lambda:False} if config=="missing-package" else {"timeout_s":"bad"} if config=="bad-timeout" else {}
        f=Fixture(tmp_path,**kw)
        if config=="missing-model":f.model.unlink()
        if config=="empty-voices":f.voices.write_bytes(b"")
        try:
            assert (await f.status()).json()["status"]=="unavailable"
            assert (await f.post()).status_code==503 and not f.loads and not f.calls
        finally:await f.close()
    asyncio.run(run())


def test_invalid_input_and_rate_limit_no_model_load(tmp_path):
    async def run():
        f=Fixture(tmp_path)
        try:
            for body in ({"text":" "},{"text":"x"*5001},{"text":"x","speed":3},{"text":"x","speed":0},{"text":"x","voice":"unknown"}):
                assert (await f.post(body)).status_code==422
            assert not f.loads and f.rate.await_count==0
            f.rate.side_effect=HTTPException(429,"Fixture limit")
            assert (await f.post()).status_code==429 and not f.loads
        finally:await f.close()
    asyncio.run(run())


def test_load_failure_truthful_then_retry_and_render_failure_sanitised(tmp_path,caplog):
    async def run():
        f=Fixture(tmp_path);f.load_fail=True
        try:
            r=await f.post();assert r.status_code==503 and "private fixture" not in r.text
            assert (await f.status()).json()["status"]=="load_failed"
            f.load_fail=False;f.render_fail=True
            r=await f.post();assert r.status_code==502 and "private fixture" not in r.text
            assert "private fixture" not in caplog.text
            f.render_fail=False
            assert (await f.post()).status_code==200 and len(f.loads)==2
        finally:await f.close()
    asyncio.run(run())


@pytest.mark.parametrize("audio",[b"",b"RIFF fake",WAV[:-2],None])
def test_invalid_wav_is_never_success(tmp_path,audio):
    async def run():
        f=Fixture(tmp_path);f.audio=audio
        try:
            assert (await f.post()).status_code==502
            f.audio=WAV;assert (await f.post()).status_code==200
        finally:await f.close()
    asyncio.run(run())


@pytest.mark.parametrize("cancel_request",[False,True])
def test_busy_slot_owned_until_actual_worker_exits(tmp_path,cancel_request):
    async def run():
        f=Fixture(tmp_path,timeout_s=.08);f.block=True
        try:
            owner=asyncio.create_task(f.post())
            for _ in range(100):
                if f.start.is_set():break
                await asyncio.sleep(.002)
            assert f.start.is_set()
            if cancel_request:
                owner.cancel()
                with pytest.raises(asyncio.CancelledError):await owner
            else:
                assert (await owner).status_code==504
            assert (await f.status()).json()["status"]=="busy"
            assert (await f.post(account="b")).status_code==503 and len(f.calls)==1
            f.block=False;f.release.set()
            for _ in range(100):
                if (await f.status()).json()["status"]!="busy":break
                await asyncio.sleep(.005)
            assert (await f.post(account="b")).status_code==200 and len(f.calls)==2 and len(f.loads)==1
        finally:await f.close()
    asyncio.run(run())


def test_render_adapter_passes_voice_speed_and_language(monkeypatch):
    import sys
    from types import SimpleNamespace
    calls=[]
    class Engine:
        def create(self,text,**kw):
            calls.append((text,kw))
            return [0,0,0],24000
    def write(buf,samples,rate,**kw):
        assert samples==[0,0,0] and rate==24000 and kw=={"format":"WAV","subtype":"PCM_16"}
        buf.write(WAV)
    monkeypatch.setitem(sys.modules,"soundfile",SimpleNamespace(write=write))
    assert m._render_local(Engine(),"Fixture British","bm_george",.75)==WAV
    assert m._render_local(Engine(),"Fixture American","af_heart",1.25)==WAV
    assert calls==[("Fixture British",{"voice":"bm_george","speed":.75,"lang":"en-gb"}),
                   ("Fixture American",{"voice":"af_heart","speed":1.25,"lang":"en-us"})]


def test_oversized_or_wrong_width_wav_rejected(monkeypatch):
    monkeypatch.setattr(m,"MAX_AUDIO_BYTES",len(WAV)-1)
    assert not m._validated_wav(WAV)
    monkeypatch.setattr(m,"MAX_AUDIO_BYTES",100000)
    buf=io.BytesIO()
    with wave.open(buf,"wb") as w:
        w.setnchannels(1);w.setsampwidth(1);w.setframerate(24000);w.writeframes(bytes(240))
    assert not m._validated_wav(buf.getvalue())
