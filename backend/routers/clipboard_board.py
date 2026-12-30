"""Scoped text snippets. Explicit writes only, exact receipts, no device clipboard access."""
import uuid
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel,Field
from pymongo.errors import DuplicateKeyError

LIMIT=200
PROJECTION={"_id":0,"id":1,"content":1,"label":1,"created_at":1}
class SnippetCreate(BaseModel):
    content:str=Field(min_length=1,max_length=20000)
    label:str=Field(default="",max_length=120)
    operation_id:uuid.UUID
    model_config={"extra":"forbid"}

def normalized_stamp(value):
    if not isinstance(value,str) or len(value)>64:return None
    try:
        parsed=datetime.fromisoformat(value.replace("Z","+00:00"))
        return parsed.isoformat() if parsed.tzinfo is not None else None
    except ValueError:return None

def snippet(row):
    if not row:return None
    ident,content,label=row.get("id"),row.get("content"),row.get("label","")
    if not isinstance(ident,str) or not 1<=len(ident)<=200 or not isinstance(content,str) or not 1<=len(content)<=20000 or not isinstance(label,str) or len(label)>120:
        return None
    stamp=row.get("created_at")
    return {"id":ident,"content":content,"label":label,"created_at":normalized_stamp(stamp)}

def create_clipboard_board_router(db,auth,rate_limit,now_iso):
    router=APIRouter(tags=["clipboard-board"])
    def owner(user):
        uid=user.get("id") if isinstance(user,dict) else None
        if not isinstance(uid,str) or not uid:raise HTTPException(401,"Workspace identity unavailable")
        return uid
    @router.get("/clipboard/board")
    async def board(response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=owner(user);await rate_limit(f"clipboard_board:{uid}",max_per_min=60)
        rows=await db.clipboard.find({"user_id":uid},PROJECTION).sort("created_at",-1).limit(LIMIT+1).to_list(LIMIT+1)
        items=[];seen=set();duplicates=set();invalid=0
        for row in rows[:LIMIT]:
            item=snippet(row)
            if item is None:invalid+=1;continue
            if item["id"] in seen:duplicates.add(item["id"]);invalid+=1;continue
            seen.add(item["id"]);items.append(item)
        invalid+=sum(item["id"] in duplicates for item in items)
        return {"schema":1,"items":[item for item in items if item["id"] not in duplicates],
                "limit":LIMIT,"has_more":len(rows)>LIMIT,"invalid_count":invalid}
    @router.post("/clipboard/board")
    async def create(req:SnippetCreate,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=owner(user);await rate_limit(f"clipboard_create:{uid}",max_per_min=30)
        record_id=str(uuid.uuid5(uuid.NAMESPACE_URL,f"omniverse-clipboard:{uid}:{req.operation_id}"))
        data=req.model_dump(exclude={"operation_id"});stamp=now_iso()
        document={"_id":record_id,"id":record_id,"user_id":uid,"created_at":stamp,"updated_at":stamp,**data}
        scope={"_id":record_id,"user_id":uid}
        try:await db.clipboard.update_one(scope,{"$setOnInsert":document},upsert=True)
        except DuplicateKeyError:pass
        row=await db.clipboard.find_one(scope,PROJECTION)
        if not row:raise HTTPException(503,"Snippet save could not be confirmed")
        if row.get("id")!=record_id or any(row.get(k)!=v for k,v in data.items()):raise HTTPException(409,"Snippet operation conflicts with an existing record")
        return snippet(row)
    @router.delete("/clipboard/{cid}/board")
    async def remove(cid:str,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=owner(user);await rate_limit(f"clipboard_delete:{uid}",max_per_min=30)
        if not 1<=len(cid)<=200:raise HTTPException(422,"Invalid snippet identifier")
        scope={"id":cid,"user_id":uid}
        count=await db.clipboard.count_documents(scope,limit=2)
        if count!=1:raise HTTPException(404 if not count else 409,"Snippet unavailable or ambiguous")
        result=await db.clipboard.delete_one(scope)
        if result.deleted_count!=1 or await db.clipboard.find_one(scope,{"_id":1}) is not None:
            raise HTTPException(503,"Snippet deletion could not be confirmed")
        return {"ok":True,"id":cid}
    return router
