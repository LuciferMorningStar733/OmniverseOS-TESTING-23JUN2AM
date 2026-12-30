"""Private calendar view: local civil dates, verified receipts, no reminders."""
import re
import uuid
from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from pymongo.errors import DuplicateKeyError

LIMIT=200
FIELDS=("title","date","time","color","description")
PROJECTION={"_id":0,"id":1,**{field:1 for field in FIELDS}}

def civil_date(value):
    if not isinstance(value,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",value):return False
    try:return date.fromisoformat(value).isoformat()==value
    except ValueError:return False

def valid_time(value):
    return isinstance(value,str) and re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d",value) is not None

def valid_color(value):
    return isinstance(value,str) and re.fullmatch(r"#[0-9A-Fa-f]{6}",value) is not None

class CalendarCreate(BaseModel):
    title:str=Field(min_length=1,max_length=500)
    date:str
    time:str="09:00"
    color:str="#00F0FF"
    description:str=Field(default="",max_length=8000)
    operation_id:uuid.UUID
    model_config={"extra":"forbid"}
    @field_validator("title")
    @classmethod
    def title_text(cls,value):
        if not value.strip():raise ValueError("Title required")
        return value.strip()
    @field_validator("date")
    @classmethod
    def day(cls,value):
        if not civil_date(value):raise ValueError("Invalid calendar date")
        return value
    @field_validator("time")
    @classmethod
    def clock(cls,value):
        if not valid_time(value):raise ValueError("Invalid local time")
        return value
    @field_validator("color")
    @classmethod
    def shade(cls,value):
        if not valid_color(value):raise ValueError("Invalid event colour")
        return value

def calendar_item(row):
    if not row:return None
    ident,title=row.get("id"),row.get("title")
    description=row.get("description","")
    if not isinstance(ident,str) or not ident or len(ident)>200 or not isinstance(title,str) or not title.strip() or len(title)>500 or not isinstance(description,str) or len(description)>8000 or not civil_date(row.get("date")):
        return None
    # A legacy invalid time remains visible, but is explicitly unknown.
    time=row.get("time");color=row.get("color")
    return {"id":ident,"title":title,"date":row["date"],"time":time if valid_time(time) else None,
            "color":color if valid_color(color) else "#00F0FF","description":description}

def create_calendar_board_router(db,auth,rate_limit,now_iso):
    router=APIRouter(tags=["calendar-board"])
    def uid(user):
        ident=user.get("id") if isinstance(user,dict) else None
        if not isinstance(ident,str) or not ident:raise HTTPException(401,"Workspace identity unavailable")
        return ident
    @router.get("/events/calendar")
    async def calendar(response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        owner=uid(user);await rate_limit(f"calendar_board:{owner}",max_per_min=30)
        rows=await db.events.find({"user_id":owner},PROJECTION).sort("created_at",-1).limit(LIMIT+1).to_list(LIMIT+1)
        items=[];seen=set();duplicates=set();invalid=0
        for row in rows[:LIMIT]:
            item=calendar_item(row)
            if item is None:invalid+=1;continue
            if item["id"] in seen:duplicates.add(item["id"]);invalid+=1;continue
            seen.add(item["id"]);items.append(item)
        invalid+=sum(item["id"] in duplicates for item in items)
        items=[item for item in items if item["id"] not in duplicates]
        return {"schema":1,"items":items,"limit":LIMIT,"has_more":len(rows)>LIMIT,"invalid_count":invalid}
    @router.post("/events/calendar")
    async def create(req:CalendarCreate,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        owner=uid(user);await rate_limit(f"calendar_create:{owner}",max_per_min=30)
        record_id=str(uuid.uuid5(uuid.NAMESPACE_URL,f"omniverse-calendar:{owner}:{req.operation_id}"))
        data=req.model_dump(exclude={"operation_id"});stamp=now_iso()
        doc={"_id":record_id,"id":record_id,"user_id":owner,"created_at":stamp,"updated_at":stamp,**data}
        scope={"_id":record_id,"user_id":owner}
        try:await db.events.update_one(scope,{"$setOnInsert":doc},upsert=True)
        except DuplicateKeyError:pass
        row=await db.events.find_one(scope,PROJECTION)
        if not row:raise HTTPException(503,"Event creation could not be confirmed")
        if row.get("id")!=record_id or any(row.get(k)!=v for k,v in data.items()):raise HTTPException(409,"Event operation conflicts with an existing record")
        return calendar_item(row)
    @router.delete("/events/{eid}/calendar")
    async def remove(eid:str,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        owner=uid(user);await rate_limit(f"calendar_delete:{owner}",max_per_min=30)
        if not eid or len(eid)>200:raise HTTPException(422,"Invalid event identifier")
        scope={"id":eid,"user_id":owner}
        count=await db.events.count_documents(scope,limit=2)
        if count!=1:raise HTTPException(404 if not count else 409,"Event unavailable or ambiguous")
        result=await db.events.delete_one(scope)
        if result.deleted_count!=1 or await db.events.find_one(scope,{"_id":1}) is not None:
            raise HTTPException(503,"Event deletion could not be confirmed")
        return {"ok":True,"id":eid}
    return router
