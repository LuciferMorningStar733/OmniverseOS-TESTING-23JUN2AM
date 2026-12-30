"""Offline contract tests for the exact Mirror FastAPI route; no external calls."""
import asyncio
import importlib.util
import json
from pathlib import Path
import sys
import types
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import FastAPI

ROUTE = Path(__file__).resolve().parents[1] / "routers" / "agents.py"


async def exercise():
    auth = types.ModuleType("core.auth")
    auth.get_current_user = lambda: {"id": "fixture"}
    limiter = types.ModuleType("rate_limiter")
    limiter.rate_limiter = types.SimpleNamespace(check_rate_limit=AsyncMock())
    ai = types.ModuleType("ai_service")
    ai.generate_stream = AsyncMock()
    providers = types.ModuleType("providers")
    providers.generate_text_background = AsyncMock()
    stubs = {"core.auth": auth, "rate_limiter": limiter, "ai_service": ai, "providers": providers}
    with patch.dict(sys.modules, stubs):
        spec = importlib.util.spec_from_file_location("mirror_contract_agents", ROUTE)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        app = FastAPI()
        app.include_router(module.router)
        cases = [
            ("Move a bakery to a larger kitchen", "If permits arrive, test the ovens.", "If output rises, reassess costs."),
            ("Train for a 5 km run", "If recovery permits, extend walks.", "If sessions are consistent, try a timed run."),
            ("Start a monthly repair cafe", "If volunteers sign up, reserve a venue.", "If demand persists, evaluate a second session."),
        ]
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://fixture") as client:
            for scenario, d30, d90 in cases:
                providers.generate_text_background.return_value = json.dumps({
                    "scenario": "wrong echo", "day30Outcome": d30, "day90Outcome": d90,
                    "projectedProbability": "99%", "confidence": "98%", "risks": ["Conditional risk"],
                    "recommendations": ["ignored extra"], "keyDivergence": "If funding arrives",
                })
                r = await client.post("/ai/mirror", json={
                    "scenario": scenario, "assumptions": ["test assumption"],
                    "context": {"counts": {"memories": 1, "tasks": 3, "notes": None},
                                "taskStatus": {"total": 3, "completed": 2, "pending": 1, "unknown": 0},
                                "memories": [{"content": "PRIVATE_MEMORY"}],
                                "notes": [{"content": "PRIVATE_NOTE"}], "user_id": "PRIVATE_ID"},
                })
                assert r.status_code == 200, r.text
                result = r.json()
                assert result["source"] == "provider" and result["scenario"] == scenario
                assert result["day30Outcome"] == d30 and result["day90Outcome"] == d90
                assert result["confidence"] is None and result["projectedProbability"] is None
                prompt = providers.generate_text_background.call_args.kwargs["prompt"]
                assert "PRIVATE" not in prompt
                sent = json.loads(prompt)
                assert sent["scenario"] == scenario
                assert sent["clientSnapshot"]["taskStatus"]["completed"] == 2
                assert sent["clientSnapshot"]["notes"] is None
            # A partial structured reply is labelled, not filled with invented content.
            providers.generate_text_background.return_value = '{"day90Outcome":"If stock arrives, reopen."}'
            r = await client.post("/ai/mirror", json={"scenario": "Reopen shop"})
            assert r.json()["source"] == "partial" and r.json()["day30Outcome"] is None
            for invalid in ['not json', '[]', '{"day30Outcome":123}', '{"day30Outcome":"..."}']:
                providers.generate_text_background.return_value = invalid
                r = await client.post("/ai/mirror", json={"scenario": "Service a bike"})
                assert r.json()["source"] == "unavailable" and r.json()["projectedProbability"] is None
            providers.generate_text_background.side_effect = RuntimeError("private upstream detail")
            r = await client.post("/ai/mirror", json={"scenario": "Plan a weekend"})
            assert r.json()["source"] == "unavailable" and "private upstream detail" not in r.text
            providers.generate_text_background.side_effect = None
            calls = providers.generate_text_background.call_count
            for scenario in ["", "   "]:
                r = await client.post("/ai/mirror", json={"scenario": scenario})
                assert r.status_code == 422
            assert providers.generate_text_background.call_count == calls
            assert module._mirror_snapshot({"counts":{"tasks": 3, "notes": True, "memories": 1000},
                    "taskStatus":{"total":3,"completed":3,"pending":2,"unknown":0}}) == {"memories":None,"tasks":3,"notes":None}
            assert module._mirror_snapshot({"tasks":[{"private":"not forwarded"}],"notes":None}) == {"memories":None,"tasks":1,"notes":None}
    print("PASS: 3 distinctive provider scenarios, 1 partial, 4 malformed, 1 provider failure, 2 input validation, 2 context normalization checks (mocked ASGI).")


def test_mirror_contract():
    asyncio.run(exercise())


if __name__ == "__main__":
    test_mirror_contract()
