"""Selected Fish Audio transport. No cross-provider fallback or shared audio cache."""
import asyncio
import logging
import math
import re
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

FISH_ENDPOINT = "https://api.fish.audio/v1/tts"
MAX_AUDIO_BYTES = 16 * 1024 * 1024
MEDIA_TYPES = {
    "mp3": {"audio/mpeg", "audio/mp3"},
    "wav": {"audio/wav", "audio/x-wav", "audio/wave"},
}
OUTPUT_TYPES = {"mp3": "audio/mpeg", "wav": "audio/wav"}
MODEL_PATTERN = r"^[A-Za-z0-9._-]{1,50}$"


class FishTtsReq(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)
    model: Optional[str] = Field(default=None, max_length=50, pattern=MODEL_PATTERN)


def _plausible_audio(data: bytes, audio_format: str) -> bool:
    # A lightweight container check is not full decoding. The browser still
    # verifies actual playback. Reject obvious error bodies and short data.
    if len(data) < 100:
        return False
    if audio_format == "wav":
        return data[:4] == b"RIFF" and data[8:12] == b"WAVE"
    return data[:3] == b"ID3" or (data[0] == 0xFF and data[1] & 0xE0 == 0xE0)


def create_fish_speech_router(get_current_user, rate_limit, *, api_key,
                              default_model, audio_format, timeout_s,
                              client_factory=httpx.AsyncClient):
    router = APIRouter(tags=["fish-speech"])
    try:
        timeout_s = float(timeout_s)
    except (TypeError, ValueError, OverflowError):
        timeout_s = None

    def ready():
        return bool(api_key and audio_format in MEDIA_TYPES and
                    isinstance(timeout_s, (int, float)) and math.isfinite(timeout_s) and
                    0 < timeout_s <= 60 and re.fullmatch(MODEL_PATTERN, default_model or ""))

    @router.post("/ai/tts-fish")
    async def ai_tts_fish(req: FishTtsReq, user=Depends(get_current_user)):
        if not ready():
            raise HTTPException(503, "Fish Audio is not configured for speech")
        if not req.text.strip():
            raise HTTPException(422, "Speech text must not be blank")

        await rate_limit(f"tts_fish:{user['id']}", max_per_min=60)
        model = req.model or default_model
        payload = {
            "text": req.text,
            "format": audio_format,
            "mp3_bitrate": 128,
            "normalize": True,
            "latency": "balanced",
            "model": model,
        }
        try:
            # Bound the complete response including streaming body, not only
            # connection/read inactivity. Never read provider error bodies.
            async with asyncio.timeout(timeout_s):
                async with client_factory(timeout=timeout_s) as http:
                    async with http.stream(
                        "POST", FISH_ENDPOINT, json=payload,
                        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                    ) as resp:
                        status = resp.status_code
                        if status != 200:
                            errors = {
                                401: "Fish Audio authentication failed",
                                403: "Fish Audio access denied",
                                402: "Fish Audio credits unavailable",
                                422: "Fish Audio rejected the speech request",
                                429: "Fish Audio rate limit exceeded",
                            }
                            raise HTTPException(status if status in errors else 502,
                                                errors.get(status, "Fish Audio synthesis failed"))
                        media = resp.headers.get("content-type", "").split(";", 1)[0].strip().lower()
                        if media not in MEDIA_TYPES[audio_format]:
                            raise HTTPException(502, "Fish Audio returned an unexpected media type")
                        data = bytearray()
                        async for chunk in resp.aiter_bytes():
                            if len(chunk) > MAX_AUDIO_BYTES - len(data):
                                raise HTTPException(502, "Fish Audio response exceeded the audio limit")
                            data.extend(chunk)
                        audio_bytes = bytes(data)
            if not _plausible_audio(audio_bytes, audio_format):
                raise HTTPException(502, "Fish Audio returned incomplete or invalid audio")
            return Response(
                content=audio_bytes, media_type=OUTPUT_TYPES[audio_format],
                headers={"X-TTS-Provider": "fish-audio", "X-TTS-Model": model,
                         "X-TTS-Format": audio_format, "Cache-Control": "no-store"},
            )
        except HTTPException:
            raise
        except (TimeoutError, httpx.TimeoutException):
            logging.warning("Fish Audio speech request timed out")
            raise HTTPException(504, "Fish Audio request timed out") from None
        except Exception:
            # No provider body, exception string, request text or identifier.
            logging.warning("Fish Audio speech request failed")
            raise HTTPException(502, "Fish Audio speech request failed") from None

    @router.get("/ai/tts-fish/status")
    async def ai_tts_fish_status(user=Depends(get_current_user)):
        return {
            "configured": bool(api_key),
            "status": "ready" if ready() else "unavailable",
            "model": default_model if ready() else None,
            "format": audio_format if ready() else None,
            "endpoint": FISH_ENDPOINT,
            "timeout_s": timeout_s if ready() else None,
            "message": "Fish Audio configuration is valid" if ready() else "Fish Audio is not configured for speech",
        }

    return router
