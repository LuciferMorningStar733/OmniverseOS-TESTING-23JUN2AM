"""Account-scoped manual memory CRUD and recorded retrieval timeline.

Manual saves use existing keyword retrieval, never an external embedding call.
Legacy records and their original embedding/source metadata are preserved
unless the user explicitly changes title, content or category.
"""
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, ValidationError, field_validator
from pymongo.errors import DuplicateKeyError

LIMIT=200
Category=Literal["Personal","Preferences","Devices","Vehicles","Projects","Work","Contacts","Locations","Other"]
EDITABLE=("title","content","category","importance_score","pinned","never_forget")
PROJECTION={"_id":0,"id":1,**{k:1 for k in EDITABLE},"created_at":1,"updated_at":1,"last_used":1,"use_count":1,"embedding_source":1}
MAX_COUNT=1_000_000_000

class MemoryFields(BaseModel):
    model_config={"extra":"forbid","strict":True}
    title:str=Field(max_length=500)
    content:str=Field(min_length=1,max_length=4000)
    category:Category
    importance_score:float=Field(ge=0,le=1,allow_inf_nan=False)
    pinned:bool
    never_forget:bool
    @field_validator("content")
    @classmethod
    def readable(cls,value):
        if not value.strip():raise ValueError("Content must contain non-whitespace text")
        return value

class MemoryCreate(MemoryFields):
    operation_id:uuid.UUID=Field(strict=False)

class Part(BaseModel):
    model_config={"extra":"forbid","strict":True}
    title:str|None=Field(default=None,max_length=500)
    content:str|None=Field(default=None,min_length=1,max_length=4000)
    category:Category|None=None
    importance_score:float|None=Field(default=None,ge=0,le=1,allow_inf_nan=False)
    pinned:bool|None=None
    never_forget:bool|None=None
    @field_validator("content")
    @classmethod
    def readable(cls,value):
        if value is not None and not value.strip():raise ValueError("Content must contain non-whitespace text")
        return value

class MemoryPatch(BaseModel):
    model_config={"extra":"forbid"}
    expected:Part
    changes:Part

class MemoryDelete(BaseModel):
    model_config={"extra":"forbid"}
    expected:MemoryFields

def stamp(v):
    if not isinstance(v,str) or len(v)>64:return None
    try:
        parsed=datetime.fromisoformat(v.replace("Z","+00:00"))
        return parsed.isoformat() if parsed.tzinfo is not None else None
    except ValueError:return None

def normal_count(v):
    return v if type(v) is int and 0<=v<=MAX_COUNT else None

def item(row):
    if not row or not isinstance(row.get("id"),str) or not row["id"].strip() or len(row["id"])>200:return None
    try:fields=MemoryFields.model_validate({k:row.get(k) for k in EDITABLE}).model_dump()
    except ValidationError:return None
    return {"id":row["id"],**fields,"created_at":stamp(row.get("created_at")),"updated_at":stamp(row.get("updated_at")),
            "last_used":stamp(row.get("last_used")),"use_count":normal_count(row.get("use_count")),
            "indexing":"keyword_only" if row.get("embedding_source")=="keyword_only" else "legacy_unknown"}

def create_memory_board_router(db,auth,rate_limit,now_iso):
    router=APIRouter(tags=["memory-board"])
    def owner(user):
        uid=user.get("id") if isinstance(user,dict) else None
        if not isinstance(uid,str) or not uid:raise HTTPException(401,"Workspace identity unavailable")
        return uid
    def record_scope(uid,mid):
        if not mid.strip() or len(mid)>200:raise HTTPException(422,"Invalid memory identifier")
        return {"user_id":uid,"id":mid}
    async def unique(scope):
        count=await db.cortex_memories.count_documents(scope,limit=2)
        if count!=1:raise HTTPException(404 if not count else 409,"Memory unavailable or ambiguous")
        return await db.cortex_memories.find_one(scope,{**PROJECTION,"_id":1})
    @router.get("/memories/board")
    async def read(response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=owner(user);await rate_limit(f"memory_board:{uid}",max_per_min=30)
        rows=await db.cortex_memories.find({"user_id":uid},PROJECTION).sort([("pinned",-1),("importance_score",-1),("created_at",-1),("id",1)]).limit(LIMIT+1).to_list(LIMIT+1)
        items=[];seen=set();duplicates=set();invalid=0
        for row in rows[:LIMIT]:
            value=item(row)
            if value is None:invalid+=1;continue
            if value["id"] in seen:duplicates.add(value["id"]);invalid+=1;continue
            seen.add(value["id"]);items.append(value)
        invalid+=sum(v["id"] in duplicates for v in items)
        return {"schema":1,"items":[v for v in items if v["id"] not in duplicates],"limit":LIMIT,
                "has_more":len(rows)>LIMIT,"invalid_count":invalid}
    @router.post("/memories/board")
    async def create(req:MemoryCreate,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=owner(user);await rate_limit(f"memory_board_create:{uid}",max_per_min=30)
        ident=str(uuid.uuid5(uuid.NAMESPACE_URL,f"omniverse-memory-board:{uid}:{req.operation_id}"))
        fields=req.model_dump(exclude={"operation_id"});now=now_iso()
        scope={"_id":ident,"user_id":uid}
        document={**scope,"id":ident,**fields,"embedding":[],"embedding_source":"keyword_only",
                  "source_message":"","use_count":0,"created_at":now,"updated_at":now,"last_used":None}
        try:await db.cortex_memories.update_one(scope,{"$setOnInsert":document},upsert=True)
        except DuplicateKeyError:pass
        value=item(await db.cortex_memories.find_one(scope,PROJECTION))
        if await db.cortex_memories.count_documents({"user_id":uid,"id":ident},limit=2)!=1:
            raise HTTPException(409,"Memory operation identity unavailable or ambiguous")
        if value is None:raise HTTPException(503,"Memory save could not be confirmed")
        if value["id"]!=ident or value["indexing"]!="keyword_only" or any(value[k]!=v for k,v in fields.items()):
            raise HTTPException(409,"Memory operation conflicts with an existing record")
        return {**value,"operation_id":str(req.operation_id)}
    @router.patch("/memories/{mid}/board")
    async def patch(mid:str,req:MemoryPatch,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=owner(user);await rate_limit(f"memory_board_patch:{uid}",max_per_min=30)
        before=req.expected.model_dump(exclude_unset=True);changes=req.changes.model_dump(exclude_unset=True)
        if not changes or set(changes)!=set(before) or any(v is None for v in [*before.values(),*changes.values()]):
            raise HTTPException(422,"Supply matching before and changed fields")
        scope=record_scope(uid,mid);row=await unique(scope);current=item(row)
        if current is None or any(current[k]!=v for k,v in before.items()):raise HTTPException(409,"Memory changed; reload before editing")
        changed={k:v for k,v in changes.items() if v!=current[k]}
        if not changed:return current
        update={**changed,"updated_at":now_iso()}
        if set(changed)&{"title","content","category"}:update.update(embedding=[],embedding_source="keyword_only")
        exact={**scope,"_id":row["_id"],**before}
        result=await db.cortex_memories.update_one(exact,{"$set":update})
        if result.matched_count!=1:raise HTTPException(409,"Memory changed; reload before editing")
        saved=item(await db.cortex_memories.find_one({**scope,"_id":row["_id"]},PROJECTION))
        if saved is None or any(saved[k]!=v for k,v in changed.items()) or (set(changed)&{"title","content","category"} and saved["indexing"]!="keyword_only"):
            raise HTTPException(503,"Memory update could not be confirmed")
        return saved
    @router.delete("/memories/{mid}/board")
    async def remove(mid:str,req:MemoryDelete,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=owner(user);await rate_limit(f"memory_board_delete:{uid}",max_per_min=30)
        scope=record_scope(uid,mid);row=await unique(scope);current=item(row)
        expected=req.expected.model_dump()
        if current is None or any(current[k]!=v for k,v in expected.items()):raise HTTPException(409,"Memory changed; review before deleting")
        result=await db.cortex_memories.delete_one({**scope,"_id":row["_id"],**expected})
        if result.deleted_count!=1 or await db.cortex_memories.find_one(scope,{"_id":1}) is not None:
            raise HTTPException(503,"Memory deletion could not be confirmed")
        return {"ok":True,"id":mid}
    @router.get("/memories/board/timeline")
    async def timeline(response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=owner(user);await rate_limit(f"memory_board_timeline:{uid}",max_per_min=30)
        current=datetime.fromisoformat(now_iso().replace("Z","+00:00")).astimezone(timezone.utc).date()
        start=current-timedelta(days=363);start_key=start.isoformat();end_key=current.isoformat()
        rows=await db.memory_activity.find({"user_id":uid,"date":{"$gte":start_key,"$lte":end_key}},
                                          {"_id":0,"date":1,"count":1}).sort("date",1).limit(365).to_list(365)
        values={}
        for row in rows:
            key=row.get("date");count=normal_count(row.get("count"))
            try:valid=isinstance(key,str) and date.fromisoformat(key).isoformat()==key and start_key<=key<=end_key
            except ValueError:valid=False
            if not valid or count is None or key in values:return {"schema":1,"status":"incomplete","days":None}
            values[key]=count
        if len(rows)>364:return {"schema":1,"status":"incomplete","days":None}
        days=[{"date":(start+timedelta(days=i)).isoformat(),"count":values.get((start+timedelta(days=i)).isoformat(),0)} for i in range(364)]
        return {"schema":1,"status":"complete","days":days,"start_date":start_key,"end_date":end_key,
                "total_active_days":sum(d["count"]>0 for d in days),"total_retrievals":sum(d["count"] for d in days),
                "max_count":max(d["count"] for d in days)}
    return router
