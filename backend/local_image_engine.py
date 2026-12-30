"""Bounded, explicitly server-local image generation. No automatic downloads or cloud fallback."""
import asyncio
import base64
import binascii
import importlib.util
import logging
import os
import secrets
import time
import uuid
from io import BytesIO
from pathlib import Path
from datetime import datetime, timezone
from PIL import Image
from pymongo.errors import DuplicateKeyError

logger=logging.getLogger(__name__)
MODEL="black-forest-labs/FLUX.1-schnell"
MAX_BYTES=4*1024*1024
MAX_PIXELS=2048*2048
ACTIVE={"queued","loading_model","generating","validating"}
TERMINAL={"completed","failed"}
FIELDS=("prompt","engine","width","height","steps","requested_seed")
JOB_PROJECTION={"_id":0,"id":1,"operation_id":1,"prompt":1,"engine":1,"width":1,"height":1,"steps":1,"seed":1,"requested_seed":1,"status":1,"created_at":1,"updated_at":1}
IMAGE_PROJECTION={"_id":0,"id":1,"operation_id":1,"prompt":1,"image_b64":1,"provider":1,"model":1,"runtime":1,"seed":1,"created_at":1,"duration_ms":1}

class ImageJobError(Exception):
    def __init__(self,status,message):super().__init__(message);self.status=status

def now_iso():return datetime.now(timezone.utc).isoformat()
def iso_stamp(v):
    if isinstance(v,datetime):return (v if v.tzinfo else v.replace(tzinfo=timezone.utc)).isoformat()
    if not isinstance(v,str) or len(v)>64:return None
    try:
        d=datetime.fromisoformat(v.replace("Z","+00:00"));return d.isoformat() if d.tzinfo else None
    except ValueError:return None

def valid_uuid(v):
    try:return str(uuid.UUID(str(v)))==str(v).lower()
    except (ValueError,TypeError,AttributeError):return False

def operation_job_id(owner,operation):
    return str(uuid.uuid5(uuid.NAMESPACE_URL,f"omniverse-image-workspace:{owner}:{operation}"))

def validate_asset(raw,expected=None):
    """Decode actual bounded raster; no external retrieval or procedural substitution."""
    if not isinstance(raw,bytes) or not 1<=len(raw)<=MAX_BYTES:raise ValueError("Unconfirmed image size")
    with Image.open(BytesIO(raw)) as im:
        if im.format not in {"PNG","JPEG"}:raise ValueError("Unsupported image format")
        width,height=im.size
        if not 1<=width<=2048 or not 1<=height<=2048 or width*height>MAX_PIXELS:raise ValueError("Invalid image dimensions")
        if getattr(im,"is_animated",False):raise ValueError("Unsupported animated image")
        if expected is not None and (width,height)!=expected:raise ValueError("Unexpected output dimensions")
        mime="image/png" if im.format=="PNG" else "image/jpeg"
        im.verify()
    # Pillow verify alone doesn't decode every pixel.
    with Image.open(BytesIO(raw)) as im:im.load()
    return {"image_b64":base64.b64encode(raw).decode("ascii"),"mime":mime,"byte_size":len(raw),"width":width,"height":height}

def stored_asset(row):
    v=row.get("image_b64")
    if not isinstance(v,str) or len(v)>4*((MAX_BYTES+2)//3):return None
    try:return validate_asset(base64.b64decode(v,validate=True))
    except (ValueError,binascii.Error,OSError,Image.DecompressionBombError):return None

def image_item(row):
    if not isinstance(row,dict) or not isinstance(row.get("id"),str) or not row["id"].strip() or len(row["id"])>200:return None
    prompt=row.get("prompt")
    if not isinstance(prompt,str) or not prompt.strip() or len(prompt)>4000:return None
    asset=stored_asset(row)
    if asset is None:return None
    provider=row.get("provider");model=row.get("model");runtime=row.get("runtime")
    return {"id":row["id"],"prompt":prompt,**asset,"provider":provider if isinstance(provider,str) and len(provider)<=200 else None,
            "model":model if isinstance(model,str) and len(model)<=200 else None,
            "runtime":runtime if isinstance(runtime,str) and len(runtime)<=80 else None,
            "created_at":iso_stamp(row.get("created_at")),"operation_id":row.get("operation_id") if valid_uuid(row.get("operation_id")) else None}

class OmniLocalImageEngine:
    def __init__(self,synthesize=None):
        self.model_name="FLUX.1-schnell"
        self._synthesize=synthesize
        self._jobs={}
        self._worker=asyncio.Semaphore(1)
        self._configured=False
        self._model_path=None
        self._device="cpu"
        self._discovered=False
        self._queue_lock=asyncio.Lock()
    def _discover(self):
        if self._synthesize is not None:
            self._configured=True;self._discovered=True;return
        if self._discovered and self._configured:return
        self._discovered=True
        try:
            if not all(importlib.util.find_spec(x) for x in ("torch","diffusers","transformers","accelerate","huggingface_hub")):return
            import torch
            from huggingface_hub import snapshot_download
            configured=os.environ.get("OMNI_LOCAL_IMAGE_MODEL_PATH")
            path=Path(configured) if configured else Path(snapshot_download(repo_id=MODEL,local_files_only=True))
            if not path.is_dir() or not (path/"model_index.json").is_file():return
            self._model_path=str(path)
            self.model_name="Configured local FLUX pipeline" if configured else "FLUX.1-schnell (cached configuration)"
            self._device="cuda" if torch.cuda.is_available() else "cpu"
            self._configured=True
        except Exception:
            self._configured=False
    def get_status(self):
        self._discover()
        return {"schema":1,"engine":"Server-local image runtime","status":"configured" if self._configured else "setup_required",
                "local_available":self._configured,"installed":self._configured,"cloud_available":False,
                "selected_model":self.model_name if self._configured else None,"runtime":"server_local",
                "message":"Cached model configured; generation not pre-verified." if self._configured else "A local cached model and runtime are required. No automatic download or cloud fallback."}
    @staticmethod
    def _validate(prompt,negative,width,height,steps,seed,engine,operation,user):
        if not isinstance(user,str) or not user:raise ImageJobError(401,"Workspace identity unavailable")
        if engine not in ("local","auto"):raise ImageJobError(422,"Cloud generation is not supported by this workspace")
        if not isinstance(prompt,str) or not prompt.strip() or len(prompt)>2000 or negative:raise ImageJobError(422,"Specify a non-empty prompt up to 2000 characters; negative prompts are not supported")
        if any(type(v) is not int or v<256 or v>1024 or v%16 for v in (width,height)) or type(steps) is not int or not 1<=steps<=4:raise ImageJobError(422,"Unsupported image dimensions or steps")
        if seed is not None and (type(seed) is not int or not 0<=seed<=2147483647):raise ImageJobError(422,"Invalid seed")
        if not valid_uuid(operation):raise ImageJobError(422,"Invalid operation identity")
    def _prune(self,evict_for_new=False):
        now=time.monotonic()
        for key,j in list(self._jobs.items()):
            if j.get("finished_mono") is not None and now-j["finished_mono"]>1800:self._jobs.pop(key,None)
        while evict_for_new and len(self._jobs)>=8:
            terminals=[(j.get("finished_mono",0),k) for k,j in self._jobs.items() if j["status"] in TERMINAL]
            if not terminals:break
            self._jobs.pop(min(terminals)[1],None)
    async def enqueue_generation(self,prompt,negative_prompt="",width=1024,height=1024,steps=4,seed=None,db_instance=None,user_id=None,engine="local",operation_id=None):
        operation=str(operation_id or uuid.uuid4()).lower()
        self._validate(prompt,negative_prompt,width,height,steps,seed,engine,operation,user_id)
        if db_instance is None:raise ImageJobError(503,"Durable job store unavailable")
        job_id=operation_job_id(user_id,operation);scope={"_id":job_id,"user_id":user_id}
        wanted={"prompt":prompt,"engine":"local","width":width,"height":height,"steps":steps,"requested_seed":seed}
        async with self._queue_lock:
            existing=await db_instance.image_jobs.find_one(scope)
            if existing is not None:
                if any(existing.get(k)!=v for k,v in wanted.items()):raise ImageJobError(409,"Operation identity already has different details")
                return job_id # durable operation reuse never launches another worker
            await asyncio.to_thread(self._discover)
            if not self._configured:raise ImageJobError(503,"Server-local image runtime or cached model unavailable")
            self._prune(evict_for_new=True)
            active=[j for j in self._jobs.values() if j["status"] in ACTIVE]
            if len(active)>=3 or any(j["user_id"]==user_id for j in active) or len(self._jobs)>=8:
                raise ImageJobError(429,"A generation is already pending or the worker is busy")
            stamp=now_iso()
            document={**scope,"id":job_id,"operation_id":operation,**wanted,"seed":seed if seed is not None else secrets.randbelow(2147483648),
                      "status":"queued","created_at":stamp,"updated_at":stamp}
            try:await db_instance.image_jobs.insert_one(document)
            except DuplicateKeyError:
                existing=await db_instance.image_jobs.find_one(scope)
                if existing is None or any(existing.get(k)!=v for k,v in wanted.items()):raise ImageJobError(409,"Operation identity unavailable or conflicting")
                return job_id
            job={**document,"progress":0,"persisted":False,"image":None}
            self._jobs[job_id]=job
            asyncio.create_task(self._process(job_id,db_instance))
            return job_id
    def _run_local(self,job):
        if self._synthesize is not None:return self._synthesize(job)
        import torch
        from diffusers import FluxPipeline
        dtype=torch.bfloat16 if self._device=="cuda" else torch.float32
        pipe=FluxPipeline.from_pretrained(self._model_path,torch_dtype=dtype,local_files_only=True)
        pipe.to(self._device)
        generator=torch.Generator(device=self._device).manual_seed(job["seed"])
        image=pipe(job["prompt"],width=job["width"],height=job["height"],num_inference_steps=job["steps"],guidance_scale=0.0,generator=generator).images[0]
        buffer=BytesIO();image.save(buffer,format="PNG");return buffer.getvalue()
    async def _state(self,job,db,status,progress):
        job.update(status=status,progress=progress,updated_at=now_iso())
        try:await db.image_jobs.update_one({"_id":job["id"],"user_id":job["user_id"]},{"$set":{"status":status,"updated_at":job["updated_at"]}})
        except Exception:logger.warning("Image job state persistence unconfirmed")
    async def _process(self,job_id,db):
        job=self._jobs.get(job_id)
        if job is None:return
        started=time.monotonic()
        async with self._worker:
            try:
                # The blocking local call includes model loading and inference;
                # don't manufacture a fake stage transition or percent.
                await self._state(job,db,"generating",0)
                raw=await asyncio.to_thread(self._run_local,job)
                await self._state(job,db,"validating",85)
                asset=validate_asset(raw,(job["width"],job["height"]))
                if asset["mime"]!="image/png":raise ValueError("Local pipeline did not return PNG")
                duration=int((time.monotonic()-started)*1000)
                record={"_id":job_id,"id":job_id,"user_id":job["user_id"],"operation_id":job["operation_id"],"prompt":job["prompt"],
                        "image_b64":asset["image_b64"],"provider":"Server-local PyTorch","model":self.model_name,"runtime":"server_local",
                        "seed":job["seed"],"width":asset["width"],"height":asset["height"],"duration_ms":duration,"created_at":now_iso()}
                persisted=False
                try:
                    await db.ai_images.insert_one(record)
                    saved=await db.ai_images.find_one({"_id":job_id,"user_id":job["user_id"]},IMAGE_PROJECTION)
                    persisted=bool(saved and saved.get("id")==job_id and saved.get("operation_id")==job["operation_id"] and saved.get("prompt")==job["prompt"] and saved.get("image_b64")==asset["image_b64"])
                except Exception:logger.warning("Image history save unconfirmed")
                job["image"]={"id":job_id,"operation_id":job["operation_id"],"prompt":job["prompt"],**asset,
                              "provider":"Server-local PyTorch","model":self.model_name,"runtime":"server_local","created_at":record["created_at"]}
                job["persisted"]=persisted
                await self._state(job,db,"completed",100)
            except Exception:
                logger.warning("Server-local image generation failed")
                await self._state(job,db,"failed",0)
            finally:job["finished_mono"]=time.monotonic()
    def _receipt(self,job):
        result={k:job.get(k) for k in ("id","operation_id","prompt","engine","width","height","steps","seed","status","created_at")}
        result["generation_id"]=result.pop("id")
        result["worker_observed"]=True
        result["persisted"]=job.get("persisted",False)
        if job["status"]=="completed":result["image"]=job["image"]
        if job["status"]=="failed":result["message"]="Local generation did not complete"
        return result
    async def get_job_status(self,job_id,user_id,db):
        if not valid_uuid(job_id) or not user_id:return None
        self._prune()
        job=self._jobs.get(job_id)
        if job is not None and job["user_id"]==user_id:return self._receipt(job)
        record=await db.image_jobs.find_one({"_id":job_id,"user_id":user_id},JOB_PROJECTION)
        if not record:return None
        receipt={k:record.get(k) for k in ("operation_id","prompt","engine","width","height","steps","seed","created_at")}
        receipt.update(generation_id=job_id,worker_observed=False,persisted=False)
        history=await db.ai_images.find_one({"id":job_id,"user_id":user_id},IMAGE_PROJECTION)
        image=image_item(history)
        if image and image["operation_id"]==record.get("operation_id") and image["prompt"]==record.get("prompt") and (image["width"],image["height"])==(record.get("width"),record.get("height")):
            return {**receipt,"status":"completed","image":image,"persisted":True}
        if record.get("status")=="failed":return {**receipt,"status":"failed","message":"Local generation did not complete"}
        return {**receipt,"status":"unconfirmed","message":"Stored job exists, but this worker cannot confirm its current progress. Check again or review history before trying another generation."}

local_image_engine=OmniLocalImageEngine()
