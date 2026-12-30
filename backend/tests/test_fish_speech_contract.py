"""Exact mounted factory, ASGI and synthetic HTTP transport; never connects to a provider."""
import ast
import asyncio
import json
import logging
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import APIRouter, FastAPI, Header, HTTPException
from routers import fish_speech as m

# Non-playable synthetic container fixtures; no real recordings.
MP3 = b"ID3" + bytes(160)
WAV = b"RIFF" + bytes(4) + b"WAVE" + bytes(160)
PATH = "/api/ai/tts-fish"
KEY = "placeholder-only-never-real"


def test_active_server_mounts_exact_factory_once():
    source = Path(__file__).resolve().parents[1] / "server.py"
    tree = ast.parse(source.read_text())
    candidates = [node for node in tree.body if isinstance(node, ast.Expr) and
                  isinstance(node.value, ast.Call) and ast.unparse(node.value.func) == "api.include_router"
                  and node.value.args and isinstance(node.value.args[0], ast.Call) and
                  ast.unparse(node.value.args[0].func) == "create_fish_speech_router"]
    assert len(candidates) == 1
    factory = candidates[0].value.args[0]
    assert [ast.unparse(arg) for arg in factory.args] == ["get_current_user", "rate_limit"]
    imports = [n for n in tree.body if isinstance(n, ast.ImportFrom) and n.module == "routers.fish_speech"]
    assert len(imports) == 1 and imports[0].names[0].name == "create_fish_speech_router"
    assert any(isinstance(n, ast.Assign) and any(ast.unparse(t) == "api" for t in n.targets) and
               ast.unparse(n.value) == "APIRouter(prefix='/api')" for n in tree.body)
    assert any(isinstance(n, ast.Expr) and isinstance(n.value, ast.Call) and
               ast.unparse(n.value) == "app.include_router(api)" and n.lineno > candidates[0].lineno
               for n in tree.body)
    assert not any(isinstance(n, ast.AsyncFunctionDef) and n.name in {"ai_tts_fish", "ai_tts_fish_status"}
                   for n in tree.body)


class Stream(httpx.AsyncByteStream):
    def __init__(self, chunks, delay=0):
        self.chunks = chunks
        self.delay = delay
        self.closed = False
        self.reads = 0

    async def __aiter__(self):
        if self.delay:
            await asyncio.sleep(self.delay)
        for c in self.chunks:
            self.reads += 1
            yield c

    async def aclose(self):
        self.closed = True


class Fixture:
    def __init__(self, **kw):
        self.calls = []
        self.stream = Stream([MP3[:48], MP3[48:]])
        self.status = 200
        self.media = "audio/mpeg"
        self.exception = None
        self.rate = AsyncMock()

        async def auth(x_fixture_account: str = Header(default="")):
            if not x_fixture_account:
                raise HTTPException(401, "Fixture account required")
            return {"id": x_fixture_account}

        async def transport(request):
            self.calls.append(request)
            assert str(request.url) == m.FISH_ENDPOINT
            assert request.headers["Authorization"] == "Bearer " + KEY
            if self.exception:
                raise self.exception
            return httpx.Response(self.status, headers={"Content-Type": self.media}, stream=self.stream)

        config = dict(api_key=KEY, default_model="speech-1.5", audio_format="mp3", timeout_s=1)
        config.update(kw)
        app = FastAPI()
        api = APIRouter(prefix="/api")
        api.include_router(m.create_fish_speech_router(auth, self.rate, **config,
            client_factory=lambda **args: httpx.AsyncClient(transport=httpx.MockTransport(transport), **args)))
        app.include_router(api)
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://fixture")

    async def post(self, data=None, account="a"):
        return await self.client.post(PATH, headers={"x-fixture-account":account},
                                      json={"text":"Synthetic speech fixture"} if data is None else data)

    async def close(self):
        await self.client.aclose()


def test_exact_synthetic_mp3_and_wav_response_and_rate_scope():
    async def run():
        f = Fixture()
        try:
            assert (await f.post(account="")).status_code == 401
            assert not f.calls and f.rate.await_count == 0
            r = await f.post({"text":"Synthetic response A", "model":"speech-1.5"}, "a")
            assert r.status_code == 200 and r.content == MP3
            assert r.headers["content-type"] == "audio/mpeg"
            assert r.headers["x-tts-provider"] == "fish-audio"
            assert r.headers["x-tts-model"] == "speech-1.5"
            assert r.headers["cache-control"] == "no-store"
            assert f.stream.closed
            assert json.loads(f.calls[0].content)["text"] == "Synthetic response A"
            f.rate.assert_awaited_once_with("tts_fish:a", max_per_min=60)
            f.stream=Stream([MP3]);r=await f.post(account="b")
            assert r.status_code==200 and len(f.calls)==2
            assert f.rate.await_args.args == ("tts_fish:b",)
            status = await f.client.get(PATH+"/status",headers={"x-fixture-account":"a"})
            assert status.json()["status"]=="ready" and KEY not in status.text
            assert len(f.calls)==2
            assert (await f.client.get(PATH+"/status")).status_code==401
        finally:
            await f.close()
        f = Fixture(audio_format="wav");f.media="audio/x-wav";f.stream=Stream([WAV])
        try:
            r=await f.post();assert r.status_code==200 and r.content==WAV
            assert r.headers["content-type"]=="audio/wav"
            assert json.loads(f.calls[0].content)["format"]=="wav"
        finally:await f.close()
    asyncio.run(run())


@pytest.mark.parametrize(("provider","expected"),[(401,401),(403,403),(402,402),(422,422),(429,429),(500,502),(502,502),(206,502),(302,502)])
def test_provider_failure_returns_fixed_status_and_no_fallback(provider,expected,caplog):
    async def run():
        f=Fixture();f.status=provider;f.media="application/json";f.stream=Stream([b"private fixture detail"])
        try:
            r=await f.post()
            assert r.status_code==expected and "private fixture detail" not in r.text and KEY not in r.text
            assert "private fixture detail" not in caplog.text
            assert len(f.calls)==1 and f.stream.reads==0 and f.stream.closed
        finally:await f.close()
    asyncio.run(run())


@pytest.mark.parametrize(("media","body"),[
    ("application/json", MP3),("audio/wav",WAV),("audio/mpeg",b""),("audio/mpeg",b"ID3"),
    ("audio/mpeg",b"not actually an audio container"*10),
])
def test_wrong_type_short_or_non_audio_rejected(media,body):
    async def run():
        f=Fixture();f.media=media;f.stream=Stream([body])
        try:
            r=await f.post();assert r.status_code==502 and len(f.calls)==1 and f.stream.closed
            assert "x-tts-provider" not in r.headers
        finally:await f.close()
    asyncio.run(run())


def test_body_cap_transport_timeout_and_full_deadline(monkeypatch,caplog):
    async def run():
        monkeypatch.setattr(m,"MAX_AUDIO_BYTES",200)
        f=Fixture();f.stream=Stream([MP3,bytes(100)])
        try:
            r=await f.post();assert r.status_code==502 and f.stream.closed and len(f.calls)==1
            f.exception=httpx.ReadTimeout("private fixture detail "+KEY)
            r=await f.post();assert r.status_code==504 and KEY not in r.text
            f.exception=RuntimeError("private fixture detail "+KEY)
            r=await f.post();assert r.status_code==502 and KEY not in r.text
            assert KEY not in caplog.text and "private fixture detail" not in caplog.text
        finally:await f.close()
        f=Fixture(timeout_s=.03);f.stream=Stream([MP3],delay=.2)
        try:
            r=await f.post();assert r.status_code==504 and f.stream.closed and len(f.calls)==1
        finally:await f.close()
    asyncio.run(run())


@pytest.mark.parametrize("config",[{"api_key":""},{"audio_format":"invalid"},{"timeout_s":"bad"},{"timeout_s":float("nan")},{"default_model":"invalid model"}])
def test_unready_config_zero_provider_calls(config):
    async def run():
        f=Fixture(**config)
        try:
            assert (await f.post()).status_code==503 and not f.calls
            s=await f.client.get(PATH+"/status",headers={"x-fixture-account":"a"})
            assert s.status_code==200 and s.json()["status"]=="unavailable" and KEY not in s.text
        finally:await f.close()
    asyncio.run(run())


def test_input_validation_and_rate_limit_prevent_provider_call():
    async def run():
        f=Fixture()
        try:
            for body in ({"text":""},{"text":"  "},{"text":"x"*4001},{"text":"a","model":"invalid model"}):
                assert (await f.post(body)).status_code==422
            assert not f.calls
            f.rate.side_effect=HTTPException(429,"Fixture limit")
            assert (await f.post()).status_code==429 and not f.calls
        finally:await f.close()
    asyncio.run(run())
