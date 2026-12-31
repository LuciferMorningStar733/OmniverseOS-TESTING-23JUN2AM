"""Auto-title exact active routes against inert ASGI/database/provider fixtures."""
import ast
import asyncio
import re
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Optional
import httpx
import mongomock
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException
from fastapi.responses import Response as FastAPIResponse
from pydantic import BaseModel, Field
from test_task_board_contract import Cursor

root = Path(__file__).resolve().parents[1]


class Collection:
    def __init__(self, raw):
        self.raw = raw
    def find(self, q, p):
        assert "user_id" in q
        return Cursor(self.raw.find(q, p))
    async def find_one(self, q, p, **kwargs):
        assert "user_id" in q
        return self.raw.find_one(q, p, **kwargs)
    async def find_one_and_update(self, q, patch, **kwargs):
        assert "user_id" in q and not kwargs.get("upsert", False)
        # mongomock may re-check the mutated CAS predicate when returning AFTER.
        # Model the documented atomic matched-document postimage synchronously instead.
        before = self.raw.find_one(q)
        if before is None:
            return None
        result = self.raw.update_one(q, patch, upsert=False)
        assert result.matched_count == 1
        return self.raw.find_one({"_id": before["_id"]}, kwargs.get("projection")) if kwargs.get("return_document") else before
    async def delete_one(self, q):
        assert "user_id" in q
        return self.raw.delete_one(q)
    async def delete_many(self, q):
        assert "user_id" in q
        return self.raw.delete_many(q)


async def auth(x_fixture_user: str = Header(default="")):
    if not x_fixture_user:
        raise HTTPException(401)
    return {"id": x_fixture_user}


async def exercise(source):
    raw = mongomock.MongoClient().fixture
    db = SimpleNamespace(chat_sessions=Collection(raw.chat_sessions), chat_messages=Collection(raw.chat_messages))
    api = APIRouter()
    calls = []
    gates = asyncio.Queue()
    stamp = "2026-12-31T12:00:00Z"

    async def generate(*args, **kwargs):
        future = asyncio.get_running_loop().create_future()
        calls.append((args, kwargs))
        await gates.put(future)
        return await future

    ns = dict(globals(), db=db, api=api, get_current_user=auth, now_iso=lambda: stamp,
              ai_service=SimpleNamespace(generate_once=generate))
    names = {"ChatSessionUpdateReq", "update_session", "delete_session", "auto_title_session",
             "_canonical_chat_id", "_chat_session_scope", "_chat_search_summary", "get_chat_session"}
    nodes = [n for n in ast.parse(source).body if getattr(n, "name", None) in names or (
        isinstance(n, ast.Assign) and any(getattr(t, "id", None) == "_CHAT_SEARCH_FIELDS" for t in n.targets))]
    assert len(nodes) == 9
    exec(compile(ast.Module(body=nodes, type_ignores=[]), "server.py:exact_auto_title", "exec"), ns)
    app = FastAPI()
    app.include_router(api, prefix="/api")

    def seed(sid, *, title="New Chat", owner="a", doc_id=None, content="Ordinary fixture", app_type="chat", source=None):
        doc = {"id": doc_id or f"doc-{owner}-{sid}", "user_id": owner, "session_id": sid,
               "title": title, "updated_at": stamp, "pinned": False}
        if app_type is not None:
            doc["app_type"] = app_type
        if source is not None:
            doc["title_source"] = source
        raw.chat_sessions.insert_one(doc)
        if content is not None:
            raw.chat_messages.insert_one({"id": f"msg-{doc['id']}", "user_id": owner, "session_id": sid,
                                          "role": "user", "content": content, "created_at": stamp})

    seed("normal", app_type=None)
    seed("named", title="Named by user")
    seed("manual", source="manual")
    seed("racing")
    seed("same")
    seed("delete")
    seed("parallel")
    seed("fallback")
    seed("empty", content=None)
    seed("tool", app_type="swarm")
    seed("duplicate", doc_id="dup1")
    seed("duplicate", doc_id="dup2")
    seed("normal", title="Other owner's title", owner="b")
    headers = {"x-fixture-user": "a"}
    base = "/api/ai/sessions/"
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://fixture") as c:
        async def start(sid):
            task = asyncio.create_task(c.post(base+sid+"/auto-title", headers=headers))
            gate = await asyncio.wait_for(gates.get(), timeout=2)
            return task, gate
        assert (await c.post(base+"normal/auto-title")).status_code == 401
        for sid in ["named", "manual"]:
            assert (await c.post(base+sid+"/auto-title", headers=headers)).json() == {"session_id": sid, "applied": False}
        for sid in ["tool", "empty", "duplicate", "missing"]:
            assert (await c.post(base+sid+"/auto-title", headers=headers)).status_code == 404
        assert not calls
        task,gate=await start("normal")
        gate.set_result("Generated ordinary title")
        got=(await task).json()
        assert got == {"session_id":"normal","title":"Generated ordinary title","title_source":"auto","updated_at":stamp,"applied":True}
        assert raw.chat_sessions.find_one({"session_id":"normal","user_id":"b"})["title"]=="Other owner's title"
        assert (await c.post(base+"normal/auto-title",headers=headers)).json()["applied"] is False
        assert len(calls)==1
        assert (await c.get(base+"normal",headers=headers)).json()["title_source"]=="auto"
        for sid,manual_title in [("racing","Human chosen title"),("same","New Chat")]:
            task,gate=await start(sid)
            renamed=(await c.patch(base+sid,headers=headers,json={"title":manual_title})).json()
            assert renamed["title_source"]=="manual"
            gate.set_result("Late automatic title")
            assert (await task).json()=={"session_id":sid,"applied":False}
            current=raw.chat_sessions.find_one({"session_id":sid,"user_id":"a"})
            assert current["title"]==manual_title and current["title_source"]=="manual"
            assert (await c.get(base+sid,headers=headers)).json()["title_source"]=="manual"
        task,gate=await start("delete")
        assert (await c.delete(base+"delete",headers=headers)).json()["ok"] is True
        gate.set_result("Must not recreate")
        assert (await task).json()=={"session_id":"delete","applied":False}
        assert raw.chat_sessions.count_documents({"session_id":"delete","user_id":"a"})==0
        first,g1=await start("parallel")
        second,g2=await start("parallel")
        g1.set_result("First confirmed title")
        assert (await first).json()["applied"] is True
        g2.set_result("Second stale title")
        assert (await second).json()["applied"] is False
        assert raw.chat_sessions.find_one({"session_id":"parallel","user_id":"a"})["title"]=="First confirmed title"
        task,gate=await start("fallback")
        gate.set_exception(RuntimeError("fixture only"))
        receipt=(await task).json()
        assert receipt["applied"] is True and receipt["title"]=="Ordinary fixture" and receipt["title_source"]=="auto"
        assert len(calls)==7
    print("PASS exact isolated title routes: owner/legacy/chat-only scope, default eligibility, manual and same-title CAS, deletion never resurrected, concurrent receipt, existing fallback, exact marker and no live provider")


def test_auto_title_contract():
    asyncio.run(exercise((root / "server.py").read_text()))
