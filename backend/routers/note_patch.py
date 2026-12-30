"""Partial note edits, preserving unrelated fields and returning verified state."""
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

class NotePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str | None = Field(default=None, max_length=2000)
    content: str | None = Field(default=None, max_length=1_048_576)
    color: str | None = Field(default=None, max_length=32)

def create_note_patch_router(db, get_current_user):
    router=APIRouter()
    @router.patch("/notes/{nid}")
    async def patch_note(nid: str, req: NotePatch, response: Response, user=Depends(get_current_user)):
        response.headers["Cache-Control"]="no-store"
        patch=req.model_dump(exclude_unset=True)
        if not patch or any(v is None for v in patch.values()):
            raise HTTPException(422,"Supply at least one non-null editable field")
        query={"id":nid,"user_id":user["id"]}
        data={**patch,"updated_at":datetime.now(timezone.utc).isoformat()}
        result=await db["notes"].update_one(query,{"$set":data})
        if not result.matched_count:
            raise HTTPException(404,"Note not found")
        record=await db["notes"].find_one(query,{"_id":0})
        if record is None or any(record.get(k)!=v for k,v in patch.items()):
            raise HTTPException(409,"Note save could not be confirmed")
        return record
    return router
