"""Deep Search exact routes: harmless synthetic local records, no provider/database startup."""
import ast
import asyncio
import re
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
import httpx
import mongomock
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException
from fastapi.responses import Response as FastAPIResponse
from pydantic import BaseModel, Field
from test_task_board_contract import Collection

root = Path(__file__).resolve().parents[1]


async def auth(x_fixture_user: str = Header(default="")):
    if not x_fixture_user:
        raise HTTPException(401)
    return {"id": x_fixture_user}


async def exercise(source):
    raw = mongomock.MongoClient().fixture
    db = SimpleNamespace(chat_sessions=Collection(raw.chat_sessions), chat_messages=Collection(raw.chat_messages))
    api = APIRouter()
    provider = AsyncMock(return_value=SimpleNamespace(indices=[-1, 1, 1, 100, 0]))
    ns = dict(globals(), db=db, api=api, get_current_user=auth, gemini_client=None,
              extract_structured=provider, SearchRerankResult=object())
    names = {"ConversationSearchReq", "_canonical_chat_id", "_chat_session_scope",
             "_chat_search_summary", "get_chat_session", "search_conversations"}
    nodes = [n for n in ast.parse(source).body if getattr(n, "name", None) in names or (
        isinstance(n, ast.Assign) and any(getattr(t, "id", None) == "_CHAT_SEARCH_FIELDS" for t in n.targets))]
    assert len(nodes) == 7
    exec(compile(ast.Module(body=nodes, type_ignores=[]), "server.py:exact_deep_search", "exec"), ns)
    app = FastAPI()
    app.include_router(api, prefix="/api")
    stamp = "2026-12-31T12:00:00Z"

    def sess(sid, title, **changes):
        return {"id": "document-" + sid, "session_id": sid, "title": title, "user_id": "fixture",
                "updated_at": stamp, "app_type": "chat", **changes}

    legacy = sess("legacy", "Ordinary legacy")
    legacy.pop("app_type")
    raw.chat_sessions.insert_many([
        sess("old", "Ordinary title", updated_at="2025-01-01T12:00:00Z"),
        sess("message", "A different title"),
        sess("tool", "Ordinary tool", app_type="swarm"),
        sess("other", "Ordinary other", user_id="other"),
        sess("duplicate", "Ordinary duplicate"),
        sess("duplicate", "Ordinary duplicate 2", id="doc-duplicate-2"),
        sess("malformed", "Ordinary malformed", updated_at="no"),
        sess("literal", "Literal [abc]"),
        legacy,
        *[sess(f"recent{i}", "Unrelated") for i in range(201)],
    ])
    raw.chat_messages.insert_many([
        {"user_id": "fixture", "session_id": sid, "content": f"Ordinary fixture {sid}",
         "role": "user", "created_at": stamp}
        for sid in ["message", "old", "tool", "orphan", "duplicate", "malformed", "other", "document-old"]
    ])
    raw.chat_messages.insert_one({"user_id": "other", "session_id": "message", "content": "Unrelated private fixture"})
    headers = {"x-fixture-user": "fixture"}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://fixture") as c:
        path = "/api/ai/search/conversations"
        assert (await c.post(path, json={"query": "Ordinary"})).status_code == 401
        assert (await c.post(path, headers=headers, json={"query": "   "})).status_code == 422
        res = await c.post(path, headers=headers, json={"query": " Ordinary ", "limit": 20})
        data = res.json()
        assert res.status_code == 200 and res.headers["cache-control"] == "no-store"
        assert data["query"] == "Ordinary" and data["limited"] is False
        hits = {h["session_id"]: h for h in data["results"]}
        assert set(hits) == {"old", "message", "legacy"}
        assert hits["old"]["session_title"] == "Ordinary title"
        assert hits["message"]["session_title"] == "A different title"
        assert hits["legacy"]["match_type"] == "title"
        assert all(h["app_type"] == "chat" for h in hits.values())
        assert "document-" not in res.text and "user_id" not in res.text
        literal = (await c.post(path, headers=headers, json={"query": "[abc]"})).json()
        assert [h["session_id"] for h in literal["results"]] == ["literal"]
        assert (await c.get("/api/ai/sessions/old")).status_code == 401
        exact = await c.get("/api/ai/sessions/old", headers=headers)
        assert exact.json() == {"session_id": "old", "title": "Ordinary title",
                                "updated_at": "2025-01-01T12:00:00Z", "pinned": False, "app_type": "chat"}
        assert exact.headers["cache-control"] == "no-store"
        for sid in ["document-old", "tool", "other", "orphan", "malformed", "duplicate"]:
            assert (await c.get("/api/ai/sessions/" + sid, headers=headers)).status_code == 404
        provider.assert_not_awaited()
        ns["gemini_client"] = object()
        ranked = (await c.post(path, headers=headers, json={"query": "Ordinary", "limit": 2})).json()
        assert ranked["limited"] is True and len(ranked["results"]) == 2
        assert len({h["session_id"] for h in ranked["results"]}) == 2
        provider.assert_awaited_once()
        ns["gemini_client"] = None
        raw.chat_sessions.insert_many([sess(f"cap{i}", "Capped match") for i in range(25)])
        capped = (await c.post(path, headers=headers, json={"query": "Capped", "limit": 20})).json()
        assert capped["limited"] is True and len(capped["results"]) == 20
        raw.chat_sessions.delete_one({"session_id": "old", "user_id": "fixture"})
        assert (await c.get("/api/ai/sessions/old", headers=headers)).status_code == 404
    print("PASS exact Deep Search ASGI: canonical IDs, title/message merge, chat/owner scope, exact older selection, malformed/orphan/duplicate omission, literal search, caps, fake rerank, deletion recheck; no live backend/provider")


def test_deep_search_contract():
    asyncio.run(exercise((root / "server.py").read_text()))
