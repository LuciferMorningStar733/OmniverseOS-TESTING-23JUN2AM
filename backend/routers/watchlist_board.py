"""Manual watchlist; no streaming, remote artwork, or provider requests."""
import uuid
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, ValidationError, field_validator
from pymongo.errors import DuplicateKeyError

LIMIT = 200

class Entry(BaseModel):
    model_config = {"extra": "forbid", "strict": True}
    id: str = Field(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
    title: str = Field(min_length=1, max_length=160)
    kind: Literal["film", "series", "other"]
    status: Literal["planned", "watching", "watched"]
    year: str = Field(pattern=r"^(|[12][0-9]{3})$")
    service: str = Field(max_length=100)
    notes: str = Field(max_length=500)

    @field_validator("title", "service", "notes")
    @classmethod
    def clean(cls, value):
        if value != value.strip() or any(ord(c) < 32 and c != "\n" for c in value):
            raise ValueError("Use trimmed readable text")
        return value

class Change(BaseModel):
    model_config = {"extra": "forbid", "strict": True}
    operation_id: uuid.UUID = Field(strict=False)
    revision: int = Field(ge=0, le=1000000000)
    items: list[Entry] = Field(max_length=LIMIT)

    @field_validator("items")
    @classmethod
    def unique(cls, value):
        if len({v.id for v in value}) != len(value):
            raise ValueError("Duplicate watchlist entries")
        return value

def create_watchlist_router(db, auth, rate_limit, *, persistent):
    router = APIRouter(tags=["watchlist"])
    collection = db["watchlist_board"]

    def scope(user, response):
        response.headers["Cache-Control"] = "no-store"
        if not persistent:
            raise HTTPException(503, "Persistent watchlist storage unavailable")
        uid = user.get("id") if isinstance(user, dict) else None
        if not isinstance(uid, str) or not uid:
            raise HTTPException(401, "Workspace identity unavailable")
        return {"_id": str(uuid.uuid5(uuid.NAMESPACE_URL, "omniverse-watchlist:" + uid)), "user_id": uid}

    async def snapshot(query):
        row = await collection.find_one(query)
        if row is None:
            return {"revision": 0, "items": [], "operation_id": None}
        try:
            change = Change.model_validate({k: row[k] for k in ("revision", "items", "operation_id")})
            if change.revision < 1:
                raise ValueError("invalid stored revision")
            return change.model_dump(mode="json")
        except (ValidationError, KeyError, ValueError):
            raise HTTPException(503, "Stored watchlist unavailable; no data overwritten")

    @router.get("/watchlist/board")
    async def read(response: Response, user=Depends(auth)):
        q = scope(user, response)
        await rate_limit("watchlist_read:" + q["user_id"], max_per_min=30)
        return {"schema": 1, "persistent": True, **await snapshot(q)}

    @router.put("/watchlist/board")
    async def save(req: Change, response: Response, user=Depends(auth)):
        q = scope(user, response)
        await rate_limit("watchlist_write:" + q["user_id"], max_per_min=30)
        before = await snapshot(q)
        payload = req.model_dump(mode="json")
        if req.revision >= 1000000000:
            raise HTTPException(409, "Watchlist revision limit reached")
        wanted = {**payload, "revision": req.revision + 1}
        if before == wanted:
            return {"schema": 1, "persistent": True, **before}
        if before["revision"] != req.revision or before["operation_id"] == payload["operation_id"]:
            raise HTTPException(409, "Watchlist has changed; review before trying again")
        # One atomic owner-scoped compare-and-save. No automatic merge or overwrite.
        try:
            if req.revision == 0:
                await collection.update_one(q, {"$setOnInsert": {**q, **wanted}}, upsert=True)
            else:
                await collection.update_one({**q, "revision": req.revision}, {"$set": wanted})
        except DuplicateKeyError:
            pass
        except Exception:
            # Lost acknowledgement is not a claimed failure; read the exact receipt.
            pass
        saved = await snapshot(q)
        if saved != wanted:
            raise HTTPException(409, "Watchlist save not confirmed; review current list")
        return {"schema": 1, "persistent": True, **saved}

    return router
