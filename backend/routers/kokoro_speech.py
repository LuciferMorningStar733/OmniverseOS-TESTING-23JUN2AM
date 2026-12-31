"""Selected local Kokoro speech. Model files must be provisioned by the operator."""
import asyncio
import importlib.util
import io
import logging
import math
import threading
import wave
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

VOICES = frozenset({
    "af_heart", "af_bella", "af_nicole", "af_sarah", "af_sky",
    "am_michael", "am_adam", "am_puck", "am_liam", "am_eric",
    "bf_emma", "bf_isabella", "bm_george", "bm_lewis",
})
MAX_AUDIO_BYTES = 16 * 1024 * 1024


class KokoroTtsReq(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    voice: str = Field(default="af_heart", max_length=40)
    speed: float = Field(default=1.0, ge=.5, le=2.0, allow_inf_nan=False)


def _packages_present():
    try:
        return all(importlib.util.find_spec(name) is not None for name in ("kokoro_onnx", "soundfile"))
    except (ImportError, ValueError):
        return False


def _load_local(model_path, voices_path):
    from kokoro_onnx import Kokoro
    return Kokoro(str(model_path), str(voices_path))


def _render_local(engine, text, voice, speed):
    import soundfile as sf
    language = "en-gb" if voice.startswith(("bf_", "bm_")) else "en-us"
    samples, rate = engine.create(text, voice=voice, speed=speed, lang=language)
    if not isinstance(rate, (int, float)) or not 8000 <= rate <= 96000:
        raise ValueError("Unsupported sample rate")
    if not 0 < len(samples) <= MAX_AUDIO_BYTES // 2:
        raise ValueError("Unsupported sample count")
    result = io.BytesIO()
    sf.write(result, samples, rate, format="WAV", subtype="PCM_16")
    return result.getvalue()


def _validated_wav(data):
    if not isinstance(data, bytes) or not 44 < len(data) <= MAX_AUDIO_BYTES:
        return False
    try:
        with wave.open(io.BytesIO(data), "rb") as audio:
            channels, width, frames = audio.getnchannels(), audio.getsampwidth(), audio.getnframes()
            if channels not in (1, 2) or width != 2 or not 8000 <= audio.getframerate() <= 96000:
                return False
            size = frames * channels * width
            return 0 < size <= MAX_AUDIO_BYTES and len(audio.readframes(frames)) == size
    except (EOFError, wave.Error, ValueError, OverflowError):
        return False


def create_kokoro_speech_router(get_current_user, rate_limit, *, model_path,
                                voices_path, timeout_s=25, packages_present=_packages_present,
                                load_engine=_load_local, render_audio=_render_local):
    router = APIRouter(tags=["kokoro-speech"])
    model = Path(model_path) if model_path else None
    voices = Path(voices_path) if voices_path else None
    try:
        timeout_s = float(timeout_s)
    except (TypeError, ValueError, OverflowError):
        timeout_s = None
    # Single actual blocking worker per process, never an unbounded queue.
    # The worker, not the client coroutine, owns release of this slot.
    slot = threading.Lock()
    engine = None
    last_load_failed = False

    def configured():
        try:
            return bool(timeout_s is not None and math.isfinite(timeout_s) and 0 < timeout_s <= 60
                        and model and voices and model.is_file() and voices.is_file()
                        and model.stat().st_size > 0 and voices.stat().st_size > 0
                        and packages_present())
        except (OSError, ImportError, ValueError):
            return False

    def work(req):
        nonlocal engine, last_load_failed
        try:
            if not configured():
                raise HTTPException(503, "Kokoro local model is not configured")
            if engine is None:
                try:
                    engine = load_engine(model, voices)
                    if engine is None:
                        raise ValueError("Model unavailable")
                    last_load_failed = False
                except Exception:
                    last_load_failed = True
                    raise HTTPException(503, "Kokoro local model failed to load") from None
            data = render_audio(engine, req.text, req.voice, req.speed)
            if not _validated_wav(data):
                raise HTTPException(502, "Kokoro returned incomplete or invalid audio")
            return data
        finally:
            slot.release()

    @router.post("/ai/tts-kokoro")
    async def ai_tts_kokoro(req: KokoroTtsReq, user=Depends(get_current_user)):
        if not req.text.strip() or req.voice not in VOICES:
            raise HTTPException(422, "Invalid Kokoro speech text or voice")
        if not configured():
            raise HTTPException(503, "Kokoro local model is not configured")
        await rate_limit(f"tts_kokoro:{user['id']}", max_per_min=60)
        if not slot.acquire(blocking=False):
            raise HTTPException(503, "Kokoro speech is busy; try again later")
        try:
            future = asyncio.get_running_loop().run_in_executor(None, work, req)
        except Exception:
            slot.release()
            raise HTTPException(503, "Kokoro worker unavailable") from None
        # If the HTTP request times out or is cancelled, do not cancel the
        # underlying blocking thread or release its slot prematurely.
        future.add_done_callback(lambda done: None if done.cancelled() else done.exception())
        try:
            audio = await asyncio.wait_for(asyncio.shield(future), timeout=timeout_s)
            return Response(content=audio, media_type="audio/wav", headers={
                "X-TTS-Provider": "kokoro", "X-Voice-Used": req.voice, "Cache-Control": "no-store",
            })
        except TimeoutError:
            raise HTTPException(504, "Kokoro speech request timed out") from None
        except HTTPException:
            raise
        except Exception:
            logging.warning("Kokoro speech synthesis failed")
            raise HTTPException(502, "Kokoro speech synthesis failed") from None

    @router.get("/ai/tts-kokoro/status")
    async def ai_tts_kokoro_status(user=Depends(get_current_user)):
        available = configured()
        return {
            "configured": available,
            "status": ("unavailable" if not available else
                       "busy" if slot.locked() else
                       "load_failed" if last_load_failed else
                       "loaded" if engine is not None else "configured"),
            "default_voice": "af_heart",
            "voices": sorted(VOICES),
        }

    return router
