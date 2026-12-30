"""Scoped task board snapshot and narrow status mutation. No external actions."""
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

STATUSES = ("todo", "doing", "done")
BOARD_LIMIT = 200
PROJECTION = {"_id": 0, "id": 1, "title": 1, "description": 1, "status": 1, "priority": 1, "created_at": 1, "updated_at": 1}

class TaskStatusReq(BaseModel):
    status: Literal["todo", "doing", "done"]
    expected_status: Optional[str] = Field(..., max_length=80)
    model_config = {"extra": "forbid"}


def _board_item(row):
    ident, title = row.get("id"), row.get("title")
    if not isinstance(ident, str) or not ident or len(ident)>200 or not isinstance(title,str) or not title.strip() or len(title)>500:
        return None
    description=row.get("description", "")
    if not isinstance(description,str) or len(description)>8000:
        return None
    status=row.get("status")
    # Keep legacy unknown states visible; a non-text value cannot be safely
    # compared as an expected status, so mark the status read as incomplete.
    valid_status = status is None or (isinstance(status,str) and len(status)<=80)
    if not valid_status: status=None
    priority=row.get("priority")
    return {"id":ident,"title":title,"description":description,"status":status,"status_editable":valid_status,
            "priority":priority if isinstance(priority,str) and len(priority)<=32 else None}


def create_task_board_router(db, auth, rate_limit, now_iso):
    router=APIRouter(tags=["task-board"])
    def identity(user):
        uid=user.get("id") if isinstance(user,dict) else None
        if not isinstance(uid,str) or not uid: raise HTTPException(401,"Workspace identity unavailable")
        return uid

    @router.get("/tasks/board")
    async def board(response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=identity(user);await rate_limit(f"task_board:{uid}",max_per_min=30)
        rows=await db.tasks.find({"user_id":uid},PROJECTION).sort("created_at",-1).limit(BOARD_LIMIT+1).to_list(BOARD_LIMIT+1)
        items=[];seen=set();duplicates=set();invalid=0
        for row in rows[:BOARD_LIMIT]:
            item=_board_item(row)
            if item is None: invalid+=1;continue
            if item["id"] in seen: duplicates.add(item["id"]);invalid+=1;continue
            seen.add(item["id"]);items.append(item)
        if duplicates:
            invalid+=sum(item["id"] in duplicates for item in items)
            items=[item for item in items if item["id"] not in duplicates]
        return {"schema":1,"items":items,"has_more":len(rows)>BOARD_LIMIT,"invalid_count":invalid,"limit":BOARD_LIMIT}

    @router.patch("/tasks/{tid}/status")
    async def update_status(tid:str,req:TaskStatusReq,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=identity(user);await rate_limit(f"task_status:{uid}",max_per_min=60)
        if not tid or len(tid)>200: raise HTTPException(422,"Invalid task identifier")
        scope={"id":tid,"user_id":uid}
        # Do not arbitrarily update one of multiple ambiguous records.
        count=await db.tasks.count_documents(scope,limit=2)
        if count!=1: raise HTTPException(404 if count==0 else 409,"Task unavailable or ambiguous")
        stamp=now_iso()
        result=await db.tasks.update_one({**scope,"status":req.expected_status},{"$set":{"status":req.status,"updated_at":stamp}})
        if result.matched_count!=1: raise HTTPException(409,"Task changed; refresh before moving it")
        row=await db.tasks.find_one(scope,PROJECTION)
        item=_board_item(row) if row else None
        if not item or item["id"]!=tid or item["status"]!=req.status or row.get("updated_at")!=stamp:
            raise HTTPException(503,"Task status could not be confirmed; refresh before retrying")
        return item
    @router.delete("/tasks/{tid}/board")
    async def remove_task(tid:str,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store"
        uid=identity(user);await rate_limit(f"task_board_delete:{uid}",max_per_min=30)
        if not tid or len(tid)>200:raise HTTPException(422,"Invalid task identifier")
        scope={"id":tid,"user_id":uid}
        count=await db.tasks.count_documents(scope,limit=2)
        if count!=1:raise HTTPException(404 if count==0 else 409,"Task unavailable or ambiguous")
        result=await db.tasks.delete_one(scope)
        if result.deleted_count!=1 or await db.tasks.find_one(scope,{"_id":1}) is not None:
            raise HTTPException(503,"Task deletion could not be confirmed; refresh before retrying")
        return {"ok":True,"id":tid}
    return router
