"""Durable reminder records and explicit acknowledgement; no background execution.

Only text reminders. Records are calculated due using server time, and surfaced
on the next connected workspace poll. No push notifications, URL actions,
arbitrary commands, provider calls, webhooks or external communication.
"""
import hashlib
import uuid
from datetime import datetime, timezone, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_DELAY=30*24*60*60*1000
PERIOD={"daily":86400000,"weekly":604800000}
LIMIT=100

class ReminderRequest(BaseModel):
    model_config=ConfigDict(extra="forbid")
    operation_id:uuid.UUID
    title:str=Field(min_length=1,max_length=180)
    delay_ms:int=Field(strict=True,ge=1000,le=MAX_DELAY)
    recur:Literal["none","daily","weekly"]="none"
    @field_validator("title")
    @classmethod
    def clean_title(cls,value):
        value=value.strip()
        if not value or any(ord(c)<32 or ord(c)==127 for c in value):
            raise ValueError("Plain reminder title required")
        return value

class Acknowledge(BaseModel):
    model_config=ConfigDict(extra="forbid")
    due_ms:int=Field(strict=True,ge=1)

def clock_ms():
    return int(datetime.now(timezone.utc).timestamp()*1000)

def record(doc,now):
    if doc is None:return None
    return {"id":doc["id"],"operation_id":doc["operation_id"],"title":doc["title"],
            "delay_ms":doc["delay_ms"],"created_ms":doc["created_ms"],"due_ms":doc["due_ms"],
            "recur":doc["recur"],"status":("due" if doc["state"]=="active" and doc["due_ms"]<=now
            else "scheduled" if doc["state"]=="active" else doc["state"]),
            "last_ack_due":doc.get("last_ack_due")}

def create_workspace_reminders_router(db,get_current_user,rate_limit,now_ms=clock_ms,persistent=True):
    router=APIRouter()
    coll=db["workspace_reminders"]
    def require_persistence():
        if not persistent:raise HTTPException(503,"Persistent reminder storage unavailable")
    @router.get("/workspace-reminders")
    async def list_reminders(response:Response,user=Depends(get_current_user)):
        require_persistence()
        uid=user["id"];now=now_ms()
        await rate_limit(f"reminder_list:{uid}",max_per_min=30)
        response.headers["Cache-Control"]="no-store"
        rows=await coll.find({"user_id":uid,"state":"active"},{"_id":0}).sort([("due_ms",1),("id",1)]).limit(LIMIT+1).to_list(LIMIT+1)
        return {"schema":1,"server_ms":now,"delivery":"connected-workspace","items":[record(d,now) for d in rows[:LIMIT]],"capped":len(rows)>LIMIT}
    @router.post("/workspace-reminders")
    async def create_reminder(req:ReminderRequest,response:Response,user=Depends(get_current_user)):
        require_persistence()
        uid=user["id"];now=now_ms()
        await rate_limit(f"reminder_create:{uid}",max_per_min=12)
        response.headers["Cache-Control"]="no-store"
        op=str(req.operation_id)
        rid=hashlib.sha256((uid+"\0"+op).encode()).hexdigest()
        query={"_id":rid,"user_id":uid}
        proposed={"id":rid,"operation_id":op,"user_id":uid,"title":req.title,"delay_ms":req.delay_ms,
                  "recur":req.recur,"state":"active","created_ms":now,"due_ms":now+req.delay_ms}
        existing=await coll.find_one(query)
        if not existing:
            if await coll.count_documents({"user_id":uid,"state":"active"})>=LIMIT:
                raise HTTPException(409,"Too many active reminders")
            # Deterministic _id and upsert let exact retry recover a lost receipt.
            try:await coll.update_one(query,{"$setOnInsert":proposed},upsert=True)
            except Exception:
                # Connection loss or atomic collision: only stored exact readback can confirm.
                pass
            existing=await coll.find_one(query)
        if not existing:raise HTTPException(503,"Reminder save unconfirmed")
        if any(existing.get(k)!=proposed[k] for k in ("operation_id","title","delay_ms","recur")):
            raise HTTPException(409,"Operation ID already belongs to a different reminder")
        return {"schema":1,"stored":True,"server_ms":now,"entry":record(existing,now)}
    @router.post("/workspace-reminders/{rid}/ack")
    async def acknowledge(rid:str,req:Acknowledge,response:Response,user=Depends(get_current_user)):
        require_persistence()
        uid=user["id"];now=now_ms();response.headers["Cache-Control"]="no-store"
        await rate_limit(f"reminder_ack:{uid}",max_per_min=30)
        query={"id":rid,"user_id":uid}
        doc=await coll.find_one(query)
        if not doc:raise HTTPException(404,"Reminder not found")
        if doc.get("last_ack_due")==req.due_ms:
            return {"schema":1,"acknowledged":True,"server_ms":now,"entry":record(doc,now)}
        if doc["state"]!="active" or doc["due_ms"]!=req.due_ms or doc["due_ms"]>now:
            raise HTTPException(409,"Reminder is not this due occurrence")
        patch={"last_ack_due":req.due_ms,"acknowledged_ms":now}
        if doc["recur"]=="none":patch["state"]="acknowledged"
        else:
            period=PERIOD[doc["recur"]]
            patch["due_ms"]=doc["due_ms"]+((now-doc["due_ms"])//period+1)*period
        try:await coll.update_one({**query,"state":"active","due_ms":req.due_ms},{"$set":patch})
        except Exception:pass
        verified=await coll.find_one(query)
        if not verified or verified.get("last_ack_due")!=req.due_ms:
            raise HTTPException(409,"Acknowledgement unconfirmed")
        return {"schema":1,"acknowledged":True,"server_ms":now,"entry":record(verified,now)}
    @router.post("/workspace-reminders/{rid}/cancel")
    async def cancel(rid:str,response:Response,user=Depends(get_current_user)):
        require_persistence()
        uid=user["id"];now=now_ms();response.headers["Cache-Control"]="no-store"
        await rate_limit(f"reminder_cancel:{uid}",max_per_min=30)
        query={"id":rid,"user_id":uid}
        doc=await coll.find_one(query)
        if not doc:raise HTTPException(404,"Reminder not found")
        if doc["state"]=="active":
            try:await coll.update_one({**query,"state":"active"},{"$set":{"state":"cancelled","cancelled_ms":now}})
            except Exception:pass
        verified=await coll.find_one(query)
        if not verified or verified["state"]!="cancelled":raise HTTPException(409,"Cancellation unconfirmed")
        return {"schema":1,"cancelled":True,"server_ms":now,"entry":record(verified,now)}
    @router.get("/workspace-return-brief")
    async def return_brief(response:Response,tz:str=Query(default="UTC",max_length=80),user=Depends(get_current_user)):
        uid=user["id"];now=now_ms();response.headers["Cache-Control"]="no-store"
        await rate_limit(f"return_brief:{uid}",max_per_min=10)
        try:zone=ZoneInfo(tz)
        except (ZoneInfoNotFoundError,ValueError):raise HTTPException(422,"Unknown time zone")
        current=datetime.fromtimestamp(now/1000,timezone.utc);items=[];sources={};partial=False
        def title(d):
            t=d.get("title")
            return t[:120] if isinstance(t,str) and t.strip() else "Untitled"
        async def read(collection,projection):
            nonlocal partial
            try:
                rows=await db[collection].find({"user_id":uid},projection).sort([("created_at",-1)]).limit(101).to_list(101)
                sources[collection]="capped" if len(rows)>100 else "available"
                partial|=len(rows)>100
                return rows[:100]
            except Exception:
                sources[collection]="unavailable";partial=True;return None
        tasks=await read("tasks",{"_id":0,"title":1,"status":1,"due_date":1})
        events=await read("events",{"_id":0,"title":1,"date":1,"time":1})
        notes=await read("notes",{"_id":0,"title":1})
        if tasks is not None:
            open_tasks=[d for d in tasks if d.get("status") in ("todo","doing","in_progress","pending")]
            if any(d.get("status") not in ("todo","doing","in_progress","pending","done","completed") for d in tasks):partial=True
            if open_tasks:items.append({"type":"action","icon":"fa-solid fa-list-check","title":f"{len(open_tasks)} open task(s) in checked records","body":", ".join(title(t) for t in open_tasks[:3]),"urgency":"normal"})
        if events is not None:
            upcoming=[]
            for d in events:
                try:
                    raw=d["date"]+"T"+d["time"]
                    local=datetime.fromisoformat(raw)
                    if local.tzinfo is None:
                        early=local.replace(tzinfo=zone,fold=0);late=local.replace(tzinfo=zone,fold=1)
                        if early.utcoffset()!=late.utcoffset():raise ValueError("Ambiguous or missing local time")
                        local=early
                    event_time=local.astimezone(timezone.utc)
                    if current<=event_time<current+timedelta(hours=24):upcoming.append((event_time,title(d)))
                except (ValueError,KeyError,TypeError):partial=True
            upcoming.sort()
            if upcoming:items.append({"type":"prep","icon":"fa-solid fa-calendar-check","title":f"{len(upcoming)} upcoming event(s) in checked records",
                                      "body":"; ".join(f"{t} · {when.astimezone(zone).strftime('%Y-%m-%d %H:%M')}" for when,t in upcoming[:3]),"urgency":"normal"})
        if notes is not None and notes:
            items.append({"type":"insight","icon":"fa-solid fa-note-sticky","title":f"{len(notes)} note(s) in checked records","body":"Recent note titles: "+", ".join(title(n) for n in notes[:3]),"urgency":"low"})
        return {"schema":1,"mode":"on-return-read-only","generatedAt":now,"timezone":tz,"partial":partial,"sources":sources,
                "greeting":"Here's what is in your workspace now." if items else "Workspace check complete." if not partial else "Some workspace sources are unavailable.",
                "items":items}
    return router
