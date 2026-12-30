"""Read-only, per-account counts of retained workspace records.

No user content is projected. UTC creation counts are not task completion,
time spent, personality, activity from deleted records or device telemetry.
"""
import asyncio
import re
from decimal import Decimal
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response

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


def _day_keys(now, days=DAYS):
    return [(now.date() - timedelta(days=days - 1 - i)).isoformat() for i in range(days)]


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


async def collect_activity(db, uid, now=None, days=DAYS):
    now = now or datetime.now(timezone.utc)
    keys = _day_keys(now, days)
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


# Dashboard data is a per-account snapshot of retained records, not telemetry.
MAX_FOCUS = 4


async def _count(collection, query):
    try:
        value = await collection.count_documents(query)
        return value if type(value) is int and value >= 0 else None
    except Exception:
        return None


async def _task_counts(db, uid):
    try:
        rows = await db["tasks"].aggregate([
            {"$match": {"user_id": uid}},
            {"$group": {"_id": "$status", "n": {"$sum": 1}}},
        ]).to_list(1001)
        if len(rows) > 1000:
            return None
        total = done = opened = 0
        for row in rows:
            n = row.get("n")
            if type(n) is not int or n < 0:
                return None
            total += n
            if row.get("_id") == "done":
                done += n
            elif row.get("_id") in ("todo", "doing"):
                opened += n
        return {"total": total, "done": done, "open": opened, "other": total-done-opened}
    except Exception:
        return None


async def _focus(db, uid, date_key, kind):
    try:
        if kind == "task":
            cursor = db["tasks"].find({"user_id": uid, "status": {"$in": ["todo", "doing"]}},
                {"_id": 0, "id": 1, "title": 1, "status": 1}).sort("created_at", -1)
        else:
            cursor = db["events"].find({"user_id": uid, "date": date_key},
                {"_id": 0, "id": 1, "title": 1, "time": 1, "date": 1}).sort("time", 1)
        docs = await cursor.limit(MAX_FOCUS+1).to_list(MAX_FOCUS+1)
        rows, invalid, seen = [], 0, set()
        for doc in docs[:MAX_FOCUS]:
            ident, title = doc.get("id"), doc.get("title")
            if not isinstance(ident, str) or not ident or len(ident)>200 or not isinstance(title, str) or not title.strip() or ident in seen:
                invalid += 1
                continue
            seen.add(ident)
            if kind == "task":
                if doc.get("status") not in ("todo","doing"):
                    invalid += 1
                    continue
                rows.append({"id": ident, "title": title.strip()[:200], "state": doc["status"]})
            else:
                if doc.get("date") != date_key:
                    invalid += 1
                    continue
                raw = doc.get("time")
                valid_time = isinstance(raw,str) and re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]",raw)
                rows.append({"id": ident, "title": title.strip()[:200], "time": raw if valid_time else None})
        return {"status": "partial" if invalid else "capped" if len(docs)>MAX_FOCUS else "complete", "items": rows}
    except Exception:
        return {"status": "unavailable", "items": []}


async def collect_dashboard(db, uid, date_key, now=None):
    now = now or datetime.now(timezone.utc)
    activity, task_counts, task_focus, event_focus = await asyncio.gather(
        collect_activity(db, uid, now=now, days=14), _task_counts(db, uid),
        _focus(db, uid, date_key, "task"), _focus(db, uid, date_key, "event"),
    )
    activity["totals"]["tasks"] = task_counts["total"] if task_counts is not None else None
    return {"schema": 1, "activity": activity, "tasks": task_counts, "focus": {
        "date": date_key, "tasks": task_focus, "events": event_focus,
    }}


async def _finite_ledger_totals(db, uid):
    # Legacy summary: retain numeric INR contract, but never publish incomplete
    # or malformed totals. The Dashboard does not request financial data.
    try:
        rows = await db["transactions"].find({"user_id": uid},
                    {"_id":0,"type":1,"amount":1}).to_list(1001)
        if len(rows) > 1000:
            return {"income": None,"expense": None,"net": None}
        amounts = {"income": 0,"expense": 0}
        for row in rows:
            value, kind = row.get("amount"), row.get("type")
            if kind not in amounts or type(value) not in (int,float,str):
                raise ValueError("Invalid amount")
            raw = str(value).strip()
            if not re.fullmatch(r"[0-9]+(?:\.[0-9]{1,2})?",raw) or len(raw)>32:
                raise ValueError("Invalid amount")
            numeric = Decimal(raw)
            if not Decimal("0.01") <= numeric <= Decimal("1000000000"):
                raise ValueError("Amount outside range")
            amounts[kind] += int(numeric*100)
        return {"income": amounts["income"]/100,"expense": amounts["expense"]/100,
                "net": (amounts["income"]-amounts["expense"])/100}
    except Exception:
        return {"income": None,"expense": None,"net": None}


async def collect_legacy_summary(db, uid):
    keys=list(COLLECTIONS)+["images"]
    results=await asyncio.gather(*(_count(db[COLLECTIONS.get(k,k)],{"user_id":uid}) for k in keys if k!="tasks"),
                                 _task_counts(db,uid),_finite_ledger_totals(db,uid))
    stats=dict(zip([k for k in keys if k!="tasks"],results[:-2]))
    counts, ledger=results[-2:]
    stats.update(tasks=counts["total"] if counts else None,tasks_done=counts["done"] if counts else None,**ledger)
    return stats


def create_analytics_activity_router(db, get_current_user, rate_limit):
    """Use the actual server's DB/auth instead of a parallel mock client."""
    router = APIRouter(prefix="/analytics", tags=["analytics"])

    @router.get("/activity")
    async def get_activity(user=Depends(get_current_user)):
        uid = user["id"]
        await rate_limit(f"analytics_activity:{uid}", max_per_min=12)
        return await collect_activity(db, uid)

    @router.get("/dashboard")
    async def get_dashboard(response: Response, date_key: str, user=Depends(get_current_user)):
        try:
            if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}",date_key) or date.fromisoformat(date_key).isoformat()!=date_key:
                raise ValueError("invalid date")
        except ValueError:
            raise HTTPException(422,"Valid calendar date required")
        response.headers["Cache-Control"] = "no-store"
        uid = user["id"]
        await rate_limit(f"analytics_dashboard:{uid}",max_per_min=12)
        return await collect_dashboard(db,uid,date_key)

    return router
