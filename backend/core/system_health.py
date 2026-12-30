"""Read-only health observations, not a claim of end-to-end availability."""
import asyncio
import re
import time
from fastapi import APIRouter, Depends, HTTPException, Response

COLLECTIONS = {"notes": "notes", "tasks": "tasks", "memories": "cortex_memories"}
PROVIDERS = {
    "gemini": ("GEMINI_API_KEY", "EMERGENT_LLM_KEY"),
    "deepseek": ("DEEPSEEK_API_KEY",),
    "groq": ("GROQ_API_KEY",),
    "cerebras": ("CEREBRAS_API_KEY",),
    "openrouter": ("OPENROUTER_API_KEY",),
}


async def _ping(db):
    started = time.perf_counter()
    try:
        if db is not None:
            result = await asyncio.wait_for(db.command("ping"), timeout=2.0)
            if isinstance(result, dict) and result.get("ok") == 1:
                return "connected", round((time.perf_counter()-started)*1000, 2)
    except Exception:
        pass
    return "disconnected", None


async def _count(db, name, uid):
    try:
        count = await asyncio.wait_for(db[name].count_documents({"user_id": uid}, maxTimeMS=1500), timeout=2.0)
        if type(count) is int and 0 <= count <= 2**53-1:
            return count
    except Exception:
        pass
    return None


def _providers(environ):
    # Only the presence of supported environment configuration is observed.
    # Never expose values, initialise an SDK, or probe a paid provider.
    return {name: {"configured": any(bool(environ.get(key, "").strip()) for key in keys),
                   "health": "not_checked"} for name, keys in PROVIDERS.items()}


def _revision(environ):
    for key in ("RENDER_GIT_COMMIT", "VERCEL_GIT_COMMIT_SHA"):
        value = environ.get(key, "")
        if isinstance(value, str) and re.fullmatch(r"(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})", value):
            return value.lower()
    return None


def create_system_health_router(db, auth, rate_limit, now_iso, *, is_mock, is_production, limiter_type, environ):
    router = APIRouter(prefix="/system", tags=["system"])

    @router.get("/health")
    async def public_health(response: Response):
        response.headers["Cache-Control"] = "no-store"
        status, _ = await _ping(db)
        # Compatibility: the public liveness endpoint still returns HTTP 200
        # and the existing healthy/degraded + database connectivity fields.
        # No record counts, commit, config or provider claims are public.
        return {"status": "healthy" if status == "connected" and not is_mock else "degraded",
                "timestamp": now_iso(), "database": {"status": status}}

    @router.get("/workspace-health")
    async def workspace_health(response: Response, user=Depends(auth)):
        response.headers["Cache-Control"] = "no-store"
        uid = user.get("id") if isinstance(user, dict) else None
        if not isinstance(uid, str) or not uid:
            raise HTTPException(401, "Workspace identity unavailable")
        await rate_limit(f"workspace_health:{uid}", max_per_min=12)
        status, latency = await _ping(db)
        values = await asyncio.gather(*(_count(db, name, uid) for name in COLLECTIONS.values())) if status == "connected" else [None]*len(COLLECTIONS)
        counts = dict(zip(COLLECTIONS, values))
        return {"schema": 1, "scope": "workspace", "timestamp": now_iso(),
                "status": "healthy" if status == "connected" and not is_mock else "degraded",
                "git_commit": _revision(environ),
                "database": {"status": status, "engine": "In-memory mock" if is_mock else "MongoDB (configured)",
                             "is_mock": is_mock, "is_production": is_production,
                             "survives_restart": False if is_mock else None,
                             "latency_ms": latency, "collections": counts},
                "rate_limiter": {"type": limiter_type, "mode": "configuration_only"},
                "ai_providers": _providers(environ)}
    return router
