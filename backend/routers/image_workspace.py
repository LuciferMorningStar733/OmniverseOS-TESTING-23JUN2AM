"""Scoped, explicit image-workspace contracts. No cloud generation or live tests."""
import uuid
import asyncio
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from local_image_engine import ImageJobError, operation_job_id, image_item, IMAGE_PROJECTION, JOB_PROJECTION

class Generate(BaseModel):
    model_config={"extra":"forbid","strict":True}
    prompt:str=Field(min_length=1,max_length=2000)
    engine:Literal["local"]
    width:int=Field(ge=256,le=1024)
    height:int=Field(ge=256,le=1024)
    steps:int=Field(ge=1,le=4)
    seed:int|None=Field(default=None,ge=0,le=2147483647)
    operation_id:uuid.UUID=Field(strict=False)

def create_image_workspace_router(db,auth,rate_limit,engine):
    router=APIRouter(tags=["image-workspace"])
    def owner(user):
        uid=user.get("id") if isinstance(user,dict) else None
        if not isinstance(uid,str) or not uid:raise HTTPException(401,"Workspace identity unavailable")
        return uid
    @router.get("/ai/image/workspace/status")
    async def status(response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store";uid=owner(user);await rate_limit(f"image-status:{uid}",max_per_min=30)
        return await asyncio.to_thread(engine.get_status)
    @router.post("/ai/image/workspace/generate")
    async def generate(req:Generate,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store";uid=owner(user);await rate_limit(f"image-generate:{uid}",max_per_min=10)
        try:job=await engine.enqueue_generation(**req.model_dump(),user_id=uid,db_instance=db)
        except ImageJobError as ex:raise HTTPException(ex.status,str(ex))
        result=await engine.get_job_status(job,uid,db)
        if not result:raise HTTPException(503,"Job receipt unconfirmed; check the same operation")
        return result
    @router.get("/ai/image/workspace/jobs/{job_id}")
    async def job(job_id:str,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store";uid=owner(user);await rate_limit(f"image-job:{uid}",max_per_min=90)
        result=await engine.get_job_status(job_id,uid,db)
        if not result:raise HTTPException(404,"Job not available")
        return result
    @router.get("/ai/image/workspace/operation/{operation_id}")
    async def operation(operation_id:uuid.UUID,response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store";uid=owner(user);await rate_limit(f"image-job:{uid}",max_per_min=90)
        result=await engine.get_job_status(operation_job_id(uid,str(operation_id)),uid,db)
        if not result:raise HTTPException(404,"Operation not confirmed")
        return result
    @router.get("/ai/image/workspace/pending")
    async def pending(response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store";uid=owner(user);await rate_limit(f"image-pending:{uid}",max_per_min=30)
        rows=await db.image_jobs.find({"user_id":uid,"status":{"$nin":["completed","failed"]}},JOB_PROJECTION).sort("created_at",-1).limit(6).to_list(6)
        return {"schema":1,"items":[{k:r.get(k) for k in ("id","operation_id","prompt","engine","width","height","steps","created_at")} for r in rows[:5]],"has_more":len(rows)>5}
    @router.get("/ai/image/workspace/history")
    async def history(response:Response,user=Depends(auth)):
        response.headers["Cache-Control"]="no-store";uid=owner(user);await rate_limit(f"image-history:{uid}",max_per_min=30)
        rows=await db.ai_images.find({"user_id":uid},IMAGE_PROJECTION).sort("created_at",-1).limit(13).to_list(13)
        items=[];invalid=0;total=0;seen=set();duplicates=set();has_more=len(rows)>12
        for row in rows[:12]:
            item=image_item(row)
            if not item:invalid+=1;continue
            if item["id"] in seen:duplicates.add(item["id"]);invalid+=1;continue
            seen.add(item["id"])
            if total+item["byte_size"]>8*1024*1024:has_more=True;break
            total+=item["byte_size"];items.append(item)
        invalid+=sum(item["id"] in duplicates for item in items)
        return {"schema":1,"items":[x for x in items if x["id"] not in duplicates],"has_more":has_more,"invalid_count":invalid,"limit":12}
    return router
