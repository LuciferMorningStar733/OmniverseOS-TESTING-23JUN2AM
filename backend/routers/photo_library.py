"""Explicit, owner-scoped photo library with verified original raster bytes.

No external image requests, EXIF extraction for display, provider calls or
automatic imports. Thumbnails are bounded local derivatives of user uploads.
"""
import asyncio
import base64
import binascii
import hashlib
import re
import uuid
import warnings
from datetime import datetime, timezone, timedelta
from io import BytesIO
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, Field

MAX_BYTES = 5 * 1024 * 1024
MAX_BASE64 = 4 * ((MAX_BYTES + 2) // 3)
MAX_DIM = 8192
MAX_PIXELS = 24 * 1024 * 1024
THUMB_MAX = 192 * 1024
THUMB_DIM = 256
PAGE = 24
MAX_OFFSET = 2400
MIMES = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}
SHA = re.compile(r"^[0-9a-f]{64}$")
META = {k: 1 for k in ("id", "operation_id", "name", "mime", "width", "height", "size", "sha256",
                       "added_at", "favorite", "thumbnail_b64", "thumbnail_sha256", "thumbnail_width",
                       "thumbnail_height", "deleted")}
META["_id"] = 0


class Upload(BaseModel):
    model_config = {"extra": "forbid", "strict": True}
    operation_id: uuid.UUID = Field(strict=False)
    name: str = Field(min_length=1, max_length=180)
    mime: Literal["image/png", "image/jpeg", "image/webp"]
    content_base64: str = Field(min_length=4, max_length=MAX_BASE64)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


class Favorite(BaseModel):
    model_config = {"extra": "forbid", "strict": True}
    expected: bool
    favorite: bool
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


class Remove(BaseModel):
    model_config = {"extra": "forbid", "strict": True}
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def valid_name(name):
    try:
        return (isinstance(name, str) and 0 < len(name) <= 180 and name == name.strip() and name not in (".", "..")
                and len(name.encode("utf-8")) <= 240 and not re.search(r"[\\/\x00-\x1f\x7f-\x9f]", name))
    except UnicodeError:
        return False


def dimensions(w, h, *, maximum=MAX_DIM, pixels=MAX_PIXELS):
    return type(w) is int and type(h) is int and 0 < w <= maximum and 0 < h <= maximum and w * h <= pixels


def decode_b64(value, limit):
    if not isinstance(value, str) or not value or len(value) > 4 * ((limit + 2) // 3):
        raise ValueError("Invalid or oversized image data")
    try:
        data = base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error) as ex:
        raise ValueError("Invalid image data") from ex
    if not 0 < len(data) <= limit or base64.b64encode(data).decode("ascii") != value:
        raise ValueError("Invalid or oversized image data")
    return data


def verified_raster(data, mime, *, thumbnail=False, make_thumbnail=True):
    """Decode only an allowed, non-animated, bounded raster; preserve original bytes."""
    limit, max_dim, max_pixels = (THUMB_MAX, THUMB_DIM, THUMB_DIM**2) if thumbnail else (MAX_BYTES, MAX_DIM, MAX_PIXELS)
    if not 0 < len(data) <= limit or mime not in MIMES.values():
        raise ValueError("Unsupported image type or size")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(data), formats=list(MIMES)) as probe:
                if MIMES.get(probe.format) != mime or not dimensions(*probe.size, maximum=max_dim, pixels=max_pixels):
                    raise ValueError("Image type or dimensions do not match")
                if getattr(probe, "n_frames", 1) != 1:
                    raise ValueError("Animated images are not supported")
                probe.verify()
            with Image.open(BytesIO(data), formats=list(MIMES)) as source:
                source.load()
                oriented = ImageOps.exif_transpose(source)
                if not dimensions(*oriented.size, maximum=max_dim, pixels=max_pixels):
                    raise ValueError("Image dimensions exceed the limit")
                w, h = oriented.size
                if thumbnail or not make_thumbnail:
                    return {"width": w, "height": h}
                oriented.thumbnail((THUMB_DIM, THUMB_DIM), Image.Resampling.LANCZOS)
                if "A" in oriented.getbands() or "transparency" in oriented.info:
                    rgba = oriented.convert("RGBA")
                    background = Image.new("RGB", rgba.size, (17, 24, 39))
                    background.paste(rgba, mask=rgba.getchannel("A"))
                    oriented = background
                else:
                    pixels = oriented.convert("RGB")
                    oriented = Image.new("RGB", pixels.size)
                    oriented.paste(pixels)
                # Encode a new JPEG without EXIF, ICC, location or other source metadata.
                out = BytesIO()
                oriented.save(out, format="JPEG", quality=80)
                thumb = out.getvalue()
                if len(thumb) > THUMB_MAX:
                    raise ValueError("Thumbnail exceeds the limit")
                return {"width": w, "height": h, "thumbnail_b64": base64.b64encode(thumb).decode("ascii"),
                        "thumbnail_sha256": hashlib.sha256(thumb).hexdigest(),
                        "thumbnail_width": oriented.width, "thumbnail_height": oriented.height}
    except (UnidentifiedImageError, OSError, SyntaxError, TypeError, Image.DecompressionBombError, Image.DecompressionBombWarning) as ex:
        raise ValueError("Image could not be decoded") from ex


def valid_uuid(value):
    try:
        return isinstance(value, str) and str(uuid.UUID(value)) == value
    except (TypeError, ValueError):
        return False


def valid_stamp(value):
    try:
        return isinstance(value, str) and len(value) <= 64 and datetime.fromisoformat(value).utcoffset() == timedelta(0)
    except (TypeError, ValueError):
        return False


def item(doc):
    if (not isinstance(doc, dict) or doc.get("deleted") is True or not valid_uuid(doc.get("id"))
            or not valid_uuid(doc.get("operation_id")) or not valid_name(doc.get("name"))
            or doc.get("mime") not in MIMES.values() or not dimensions(doc.get("width"), doc.get("height"))
            or type(doc.get("size")) is not int or not 0 < doc["size"] <= MAX_BYTES
            or not isinstance(doc.get("sha256"), str) or not SHA.fullmatch(doc["sha256"])
            or not valid_stamp(doc.get("added_at")) or type(doc.get("favorite")) is not bool
            or not dimensions(doc.get("thumbnail_width"), doc.get("thumbnail_height"), maximum=THUMB_DIM, pixels=THUMB_DIM**2)):
        return None
    try:
        if doc["thumbnail_width"] > doc["width"] or doc["thumbnail_height"] > doc["height"]:
            return None
        thumb = decode_b64(doc.get("thumbnail_b64"), THUMB_MAX)
        if hashlib.sha256(thumb).hexdigest() != doc.get("thumbnail_sha256"):
            return None
        shape = verified_raster(thumb, "image/jpeg", thumbnail=True)
        if shape != {"width": doc["thumbnail_width"], "height": doc["thumbnail_height"]}:
            return None
    except (ValueError, TypeError):
        return None
    return {k: doc[k] for k in META if k not in ("_id", "deleted")}


def original(doc, meta):
    data = decode_b64(doc.get("content_base64"), MAX_BYTES)
    if len(data) != meta["size"] or hashlib.sha256(data).hexdigest() != meta["sha256"]:
        raise ValueError("Stored photo checksum mismatch")
    shape = verified_raster(data, meta["mime"], make_thumbnail=False)
    if (shape["width"], shape["height"]) != (meta["width"], meta["height"]):
        raise ValueError("Stored photo dimension mismatch")
    return data


def photo_id(uid, op):
    # Owner and operation are unambiguous even if identifiers contain separators.
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"omniverse-photo:{len(uid)}:{uid}:{op}"))


def create_photo_library_router(db, auth, rate_limit, *, persistent):
    router = APIRouter(prefix="/photos/library", tags=["photo-library"])
    photos = db["photo_library"]

    def owner(user):
        uid = user.get("id") if isinstance(user, dict) else None
        if not isinstance(uid, str) or not uid:
            raise HTTPException(401, "Photo workspace identity unavailable")
        if not persistent:
            raise HTTPException(503, "Persistent photo storage is not configured")
        return uid

    def query(uid, ident):
        if not valid_uuid(ident):
            raise HTTPException(404, "Photo not available")
        return {"_id": ident, "user_id": uid}

    @router.get("")
    async def listing(response: Response, offset: int = Query(0, ge=0, le=MAX_OFFSET),
                      favorite: bool = False, recent: bool = False, search: str = Query("", max_length=100),
                      user=Depends(auth)):
        response.headers["Cache-Control"] = "no-store"
        uid = owner(user)
        await rate_limit(f"photo-list:{uid}", max_per_min=40)
        q = {"user_id": uid, "deleted": {"$ne": True}}
        if favorite:
            q["favorite"] = True
        if recent:
            q["added_at"] = {"$gte": (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()}
        if search.strip():
            q["name"] = {"$regex": re.escape(search.strip()), "$options": "i"}
        rows = await photos.find(q, META).sort([("added_at", -1), ("id", 1)]).skip(offset).limit(PAGE+1).to_list(PAGE+1)
        entries = await asyncio.to_thread(lambda: [item(row) for row in rows[:PAGE]])
        invalid = sum(e is None for e in entries)
        more = len(rows) > PAGE
        next_offset = offset+PAGE if more and offset+PAGE <= MAX_OFFSET else None
        return {"schema": 1, "persistent": True, "items": [e for e in entries if e], "invalid_count": invalid, "offset": offset,
                "limit": PAGE, "next_offset": next_offset, "has_more": more, "capped": more and next_offset is None}

    @router.post("")
    async def upload(req: Upload, response: Response, user=Depends(auth)):
        response.headers["Cache-Control"] = "no-store"
        uid = owner(user)
        await rate_limit(f"photo-upload:{uid}", max_per_min=12)
        if not valid_name(req.name):
            raise HTTPException(422, "Choose a valid photo name")
        op = str(req.operation_id)
        ident = photo_id(uid, op)
        q = query(uid, ident)
        try:
            data = decode_b64(req.content_base64, MAX_BYTES)
            if hashlib.sha256(data).hexdigest() != req.sha256:
                raise ValueError("Photo checksum mismatch")
            raster = await asyncio.to_thread(verified_raster, data, req.mime)
        except ValueError as ex:
            raise HTTPException(422, str(ex)) from ex
        doc = {**q, "id": ident, "operation_id": op, "name": req.name, "mime": req.mime, "sha256": req.sha256,
               "size": len(data), "content_base64": req.content_base64, "favorite": False,
               "added_at": utc_now(), "deleted": False, **raster}
        # If a write acknowledgement is lost, only exact durable readback
        # authorizes success. Retrying the same op never creates a duplicate.
        try:
            await photos.update_one(q, {"$setOnInsert": doc}, upsert=True)
        except Exception:
            pass
        try:
            saved = await photos.find_one(q)
        except Exception:
            raise HTTPException(503, "Photo save not confirmed; retry the same upload")
        if not saved:
            raise HTTPException(503, "Photo save not confirmed; retry the same upload")
        if saved.get("deleted") is True:
            raise HTTPException(410, "This photo was removed; choose a new upload")
        fields = ("name", "mime", "sha256", "size", "content_base64", "operation_id", "width", "height")
        if saved.get("id") != ident or any(saved.get(k) != doc[k] for k in fields):
            raise HTTPException(409, "Upload operation belongs to different bytes or metadata")
        meta = await asyncio.to_thread(item, saved)
        if not meta:
            raise HTTPException(503, "Photo receipt not confirmed")
        return {"schema": 1, "persistent": True, "stored": True, "operation_id": op, "entry": meta}

    @router.get("/{ident}")
    async def asset(ident: str, response: Response, user=Depends(auth)):
        response.headers["Cache-Control"] = "no-store"
        uid = owner(user)
        await rate_limit(f"photo-read:{uid}", max_per_min=60)
        doc = await photos.find_one(query(uid, ident))
        if not doc or doc.get("deleted") is True:
            raise HTTPException(404, "Photo not available")
        meta = await asyncio.to_thread(item, doc)
        if not meta or meta["id"] != ident:
            raise HTTPException(409, "Photo metadata unavailable")
        try:
            await asyncio.to_thread(original, doc, meta)
        except ValueError as ex:
            raise HTTPException(409, "Stored photo integrity not confirmed") from ex
        return {"schema": 1, "persistent": True, "entry": meta, "content_base64": doc["content_base64"]}

    @router.patch("/{ident}/favorite")
    async def favorite(ident: str, req: Favorite, response: Response, user=Depends(auth)):
        response.headers["Cache-Control"] = "no-store"
        uid = owner(user)
        await rate_limit(f"photo-mutate:{uid}", max_per_min=30)
        q = {**query(uid, ident), "deleted": {"$ne": True}, "sha256": req.sha256}
        if not await photos.find_one(q, {"_id": 1}):
            raise HTTPException(404, "Photo not available")
        try:
            await photos.update_one({**q, "favorite": req.expected}, {"$set": {"favorite": req.favorite}})
        except Exception:
            pass
        saved = await photos.find_one(q, META)
        meta = await asyncio.to_thread(item, saved)
        if not meta or meta["id"] != ident:
            raise HTTPException(503, "Favourite receipt not confirmed")
        if meta["favorite"] is not req.favorite:
            raise HTTPException(409, "Favourite state changed; refresh")
        return {"schema": 1, "persistent": True, "entry": meta}

    @router.delete("/{ident}")
    async def remove(ident: str, req: Remove, response: Response, user=Depends(auth)):
        response.headers["Cache-Control"] = "no-store"
        uid = owner(user)
        await rate_limit(f"photo-mutate:{uid}", max_per_min=30)
        q = {**query(uid, ident), "sha256": req.sha256}
        if not await photos.find_one(q, {"_id": 1}):
            raise HTTPException(404, "Photo not available")
        # Retain only a minimal owner-bound operation tombstone, not photo
        # bytes/name/thumbnail; a delayed upload retry must not resurrect it.
        removed = {k: "" for k in ("content_base64", "thumbnail_b64", "thumbnail_sha256", "thumbnail_width",
                                   "thumbnail_height", "name", "mime", "width", "height", "size", "added_at", "favorite")}
        try:
            await photos.update_one(q, {"$set": {"deleted": True}, "$unset": removed})
        except Exception:
            pass
        saved = await photos.find_one(q)
        if not saved or saved.get("id") != ident or saved.get("deleted") is not True or any(k in saved for k in removed):
            raise HTTPException(503, "Photo removal not confirmed; refresh or retry")
        return {"schema": 1, "persistent": True, "id": ident, "sha256": req.sha256, "deleted": True}

    return router
