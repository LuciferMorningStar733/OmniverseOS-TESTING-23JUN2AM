"""User-scoped virtual workspace files, not an OS filesystem.

Use the existing files collection. New records store verified base64 payloads
in the same document as metadata. Legacy text documents remain readable.
No path access, overwrite, deletion, execution, or public sharing endpoint.
"""
import base64
import binascii
import hashlib
import re
import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_BASE64 = 4 * ((MAX_FILE_BYTES + 2) // 3)
META = {key: 1 for key in (
    "id", "name", "type", "parent", "created_at", "updated_at",
    "size", "sha256", "encoding", "media_type"
)}
META["_id"] = 0


class WorkspaceEntry(BaseModel):
    operation_id: uuid.UUID
    name: str = Field(min_length=1, max_length=180)
    parent: str = Field(default="root", min_length=1, max_length=128)
    type: Literal["file", "folder"]
    content_base64: str | None = None
    media_type: str | None = Field(default=None, max_length=100)


def _valid_name(name):
    try:
        return (bool(name) and name == name.strip() and name not in (".", "..")
                and len(name.encode("utf-8")) <= 240 and not re.search(r"[\\/\x00-\x1f\x7f-\x9f]", name))
    except UnicodeError:
        return False


def _safe_media_type(value):
    if isinstance(value, str) and re.fullmatch(r"[a-zA-Z0-9!#$&^_.+-]+/[a-zA-Z0-9!#$&^_.+-]+", value):
        return value.lower()
    return "application/octet-stream"


def _decode_payload(value):
    if not isinstance(value, str) or len(value) > MAX_BASE64:
        raise HTTPException(413, "File exceeds 5 MiB")
    try:
        data = base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error):
        raise HTTPException(422, "Invalid file data")
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(413, "File exceeds 5 MiB")
    if base64.b64encode(data).decode("ascii") != value:
        raise HTTPException(422, "Noncanonical file data")
    return data


def _metadata(doc):
    is_folder = doc.get("type") == "folder"
    digest = doc.get("sha256")
    size = doc.get("size")
    binary = (not is_folder and doc.get("encoding") == "base64-v1"
              and isinstance(digest, str) and bool(re.fullmatch(r"[0-9a-f]{64}", digest))
              and type(size) is int and 0 <= size <= MAX_FILE_BYTES)
    return {
        "id": str(doc["id"]), "name": doc.get("name") if isinstance(doc.get("name"), str) else "Untitled record",
        "type": "folder" if is_folder else "file",
        "parent": doc.get("parent") or "root",
        "size": size if binary else None,
        "sha256": digest if binary else None,
        "storage": "folder" if is_folder else "stored-upload" if binary else "legacy-record",
        "media_type": _safe_media_type(doc.get("media_type")),
        "updated_at": str(doc.get("updated_at") or doc.get("created_at") or ""),
    }


def _verified_bytes(doc):
    if doc.get("type") == "folder":
        raise HTTPException(409, "Folders cannot be downloaded as files")
    if doc.get("encoding") == "base64-v1":
        try:
            data = _decode_payload(doc.get("content_base64"))
        except HTTPException:
            raise HTTPException(409, "Stored file is incomplete or invalid")
        digest = hashlib.sha256(data).hexdigest()
        if type(doc.get("size")) is not int or doc["size"] != len(data) or doc.get("sha256") != digest:
            raise HTTPException(409, "Stored file integrity check failed")
        return data, digest, "stored-upload"
    if doc.get("encoding") not in (None, "", "text"):
        raise HTTPException(409, "Legacy file encoding is unsupported")
    content = doc.get("content")
    if not isinstance(content, str) or (not content and doc.get("size") != 0):
        raise HTTPException(409, "Legacy record has no verified file content")
    try:
        data = content.encode("utf-8")
    except UnicodeError:
        raise HTTPException(409, "Legacy text is invalid")
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(413, "Legacy file exceeds the 5 MiB download limit")
    return data, hashlib.sha256(data).hexdigest(), "legacy-text"


def create_workspace_files_router(db, get_current_user, rate_limit):
    router = APIRouter(prefix="/workspace-files", tags=["workspace-files"])
    collection = db["files"]

    async def parent_exists(uid, parent):
        if parent == "root":
            return
        found = await collection.find_one({"user_id": uid, "id": parent, "type": "folder"}, {"_id": 0, "id": 1})
        if not found:
            raise HTTPException(404, "Workspace folder not found")

    @router.get("")
    async def list_entries(response: Response, parent: str = Query("root", min_length=1, max_length=128),
                           offset: int = Query(0, ge=0, le=10000),
                           user=Depends(get_current_user)):
        uid = user["id"]
        await rate_limit(f"workspace_files_list:{uid}", max_per_min=30)
        await parent_exists(uid, parent)
        query = {"user_id": uid, "parent": parent} if parent != "root" else {
            "user_id": uid, "$or": [{"parent": "root"}, {"parent": None}, {"parent": ""}],
        }
        rows = await collection.find(query, META).sort([("type", -1), ("name", 1), ("id", 1)]).skip(offset).to_list(101)
        response.headers["Cache-Control"] = "no-store"
        return {"schema": 1, "parent": parent, "items": [_metadata(doc) for doc in rows[:100] if "id" in doc],
                "next_offset": offset + 100 if len(rows) > 100 and offset < 10000 else None,
                "capped": len(rows) > 100 and offset >= 10000, "max_file_bytes": MAX_FILE_BYTES}

    @router.post("")
    async def create_entry(req: WorkspaceEntry, response: Response, user=Depends(get_current_user)):
        uid = user["id"]
        await rate_limit(f"workspace_files_create:{uid}", max_per_min=12)
        if not _valid_name(req.name):
            raise HTTPException(422, "Use a single valid file or folder name")
        await parent_exists(uid, req.parent)
        if req.type == "folder":
            if req.content_base64 is not None:
                raise HTTPException(422, "Folder cannot contain a file payload")
            data = None
            digest = None
            media = "application/octet-stream"
        else:
            if req.content_base64 is None:
                raise HTTPException(422, "File payload required")
            data = _decode_payload(req.content_base64)
            digest = hashlib.sha256(data).hexdigest()
            media = _safe_media_type(req.media_type)
        # Stable operation IDs let a client repeat an uncertain request without
        # making duplicate or overwriting records. Mongo _id uniqueness is the
        # concurrency guard; every read still includes the authenticated user.
        fid = str(uuid.uuid5(uuid.NAMESPACE_URL, f"omniverseos:workspace:v1:{uid}:{req.operation_id}"))
        key = {"_id": "workspace:" + fid, "user_id": uid}
        now = datetime.now(timezone.utc).isoformat()
        doc = {**key, "id": fid, "name": req.name, "parent": req.parent, "type": req.type,
               "created_at": now, "updated_at": now, "content": "", "size": len(data) if data is not None else 0,
               "sha256": digest, "media_type": media}
        if data is not None:
            doc.update(encoding="base64-v1", content_base64=req.content_base64)
        try:
            await collection.update_one(key, {"$setOnInsert": doc}, upsert=True)
        except Exception:
            # A retry/race may have succeeded; confirm by an exact scoped read.
            pass
        stored = await collection.find_one(key)
        if not stored:
            raise HTTPException(503, "Storage write could not be confirmed")
        if any(stored.get(k) != doc.get(k) for k in ("name", "parent", "type", "sha256", "size", "media_type")):
            raise HTTPException(409, "Operation already used with different data")
        if data is not None:
            recovered, verified, _ = _verified_bytes(stored)
            if verified != digest or recovered != data:
                raise HTTPException(409, "Stored upload could not be verified")
        response.headers["Cache-Control"] = "no-store"
        return {"schema": 1, "operation_id": str(req.operation_id), "stored": True, "entry": _metadata(stored)}

    @router.get("/{fid}/download")
    async def download_entry(fid: str, response: Response, user=Depends(get_current_user)):
        uid = user["id"]
        await rate_limit(f"workspace_files_download:{uid}", max_per_min=20)
        if not 1 <= len(fid) <= 128:
            raise HTTPException(404, "Workspace file not found")
        doc = await collection.find_one({"user_id": uid, "id": fid})
        if not doc:
            raise HTTPException(404, "Workspace file not found")
        data, digest, storage = _verified_bytes(doc)
        response.headers["Cache-Control"] = "no-store"
        return {"schema": 1, "id": fid, "name": _metadata(doc)["name"], "size": len(data),
                "sha256": digest, "storage": storage, "content_base64": base64.b64encode(data).decode("ascii")}

    return router
