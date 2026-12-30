"""Read-only, per-account counts of retained workspace records.

No user content is projected. UTC creation counts are not task completion,
time spent, personality, activity from deleted records or device telemetry.
"""
import asyncio
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends

COLLECTIONS = {
    "notes": "notes",
    "tasks": "tasks",
    "events": "events",
    "memories": "cortex_memories",
    "messages": "chat_messages",
}
DAYS = 112
HISTORY_LIMIT = 10000


def _parse_created_at(value):
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except (ValueError, TypeError):
            return None
    if not isinstance(value, datetime):
        return None
    # PyMongo may return UTC datetimes without tzinfo.
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _day_keys(now):
    return [(now.date() - timedelta(days=DAYS - 1 - i)).isoformat() for i in range(DAYS)]


async def _read_source(collection, uid, now, keys):
    total = None
    try:
        value = await collection.count_documents({"user_id": uid})
        if type(value) is int and value >= 0:
            total = value
    except Exception:
        pass
    # All app writers use UTC ISO timestamps. Widen one day for legacy ISO
    # offsets, support BSON datetimes, then parse/validate the actual UTC date.
    first = datetime.fromisoformat(keys[0]).replace(tzinfo=timezone.utc)
    start = first - timedelta(days=1)
    stop = now.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=2)
    query = {
        "user_id": uid,
        "$or": [
            {"created_at": {"$gte": start.date().isoformat(), "$lt": stop.date().isoformat()}},
            {"created_at": {"$gte": start, "$lt": stop}},
        ],
    }
    try:
        rows = await collection.find(query, {"_id": 0, "created_at": 1}).to_list(HISTORY_LIMIT + 1)
        if len(rows) > HISTORY_LIMIT:
            return total, None, "capped"
        counts = dict.fromkeys(keys, 0)
        for row in rows:
            dt = _parse_created_at(row.get("created_at"))
            if dt is not None and first <= dt <= now and dt.date().isoformat() in counts:
                counts[dt.date().isoformat()] += 1
        # A query that returned malformed date strings may have incomplete
        # day coverage. Do not publish falsely precise daily zeros.
        if any(_parse_created_at(row.get("created_at")) is None for row in rows):
            return total, None, "unavailable"
        return total, counts, "complete"
    except Exception:
        return total, None, "unavailable"


async def collect_activity(db, uid, now=None):
    now = now or datetime.now(timezone.utc)
    keys = _day_keys(now)
    results = await asyncio.gather(*(
        _read_source(db[name], uid, now, keys) for name in COLLECTIONS.values()
    ))
    totals, sources, series = {}, {}, {}
    for metric, (total, values, status) in zip(COLLECTIONS, results):
        totals[metric] = total
        sources[metric] = status
        series[metric] = values
    return {
        "schema": 1,
        "as_of": now.isoformat(),
        "timezone": "UTC",
        "basis": "retained records by creation date",
        "totals": totals,
        "sources": sources,
        "days": [
            {"date": day, **{metric: counts.get(day) if counts is not None else None
                            for metric, counts in series.items()}}
            for day in keys
        ],
    }


def create_analytics_activity_router(db, get_current_user, rate_limit):
    """Use the actual server's DB/auth instead of a parallel mock client."""
    router = APIRouter(prefix="/analytics", tags=["analytics"])

    @router.get("/activity")
    async def get_activity(user=Depends(get_current_user)):
        uid = user["id"]
        await rate_limit(f"analytics_activity:{uid}", max_per_min=12)
        return await collect_activity(db, uid)

    return router
