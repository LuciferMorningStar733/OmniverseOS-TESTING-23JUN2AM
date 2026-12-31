"""Explicitly selected Edge neural speech; no alternate provider or speech cache."""
import asyncio
import importlib.util
import logging
import math
import re
from contextlib import aclosing
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

VOICES = frozenset({
    "en-US-AvaNeural", "en-US-AndrewNeural", "en-US-EmmaNeural", "en-US-BrianNeural",
    "en-GB-SoniaNeural", "en-GB-RyanNeural", "en-AU-NatashaNeural",
})
DEFAULT_VOICE = "en-US-AvaNeural"
MAX_AUDIO_BYTES = 16 * 1024 * 1024


class EdgeSpeechReq(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(..., min_length=1, max_length=5000)
    voice: str = Field(default=DEFAULT_VOICE, max_length=60)
    rate: str = Field(default="+0%", pattern=r"^[+-][0-9]{1,3}%$")
    # The generic browser pitch multiplier has no exact mapping to Hz.
    # Use provider default, rather than silently pretending to apply it.
    pitch: Literal["+0Hz"] = "+0Hz"


def _package_present():
    try:
        return importlib.util.find_spec("edge_tts") is not None
    except (ImportError, ValueError):
        return False


def _communicate(text, voice, *, rate, pitch):
    import edge_tts
    return edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)


def _valid_mp3(data):
    return 100 <= len(data) <= MAX_AUDIO_BYTES and (
        data[:3] == b"ID3" or (data[0] == 0xFF and data[1] & 0xE0 == 0xE0)
    )


def create_edge_speech_router(get_current_user, rate_limit, *, timeout_s=12,
                               package_present=_package_present, communicate=_communicate):
    router = APIRouter(tags=["edge-speech"])
    try:
        timeout_s = float(timeout_s)
    except (TypeError, ValueError, OverflowError):
        timeout_s = None
    slot = asyncio.Lock()

    def configured():
        try:
            return bool(timeout_s is not None and math.isfinite(timeout_s)
                        and 0 < timeout_s <= 60 and package_present())
        except (ImportError, ValueError):
            return False

    @router.get("/ai/tts-edge/status")
    async def edge_status(user=Depends(get_current_user)):
        available = configured()
        return {"configured": available, "status": ("busy" if slot.locked() else "configured")
                if available else "unavailable", "default_voice": DEFAULT_VOICE,
                "voices": sorted(VOICES), "rate_supported": True, "pitch_supported": False,
                "online_service_verified": False}

    @router.post("/ai/tts-edge")
    async def edge_speech(req: EdgeSpeechReq, user=Depends(get_current_user)):
        if not req.text.strip() or req.voice not in VOICES:
            raise HTTPException(422, "Invalid Edge speech text or voice")
        if not re.fullmatch(r"[+-][0-9]{1,3}%", req.rate) or not -50 <= int(req.rate[:-1]) <= 100:
            raise HTTPException(422, "Edge speech rate is outside the supported range")
        if not configured():
            raise HTTPException(503, "Edge speech is not configured")
        await rate_limit(f"tts_edge:{user['id']}", max_per_min=60)
        if slot.locked():
            raise HTTPException(503, "Edge speech is busy; try again later")
        async with slot:
            try:
                data = bytearray()
                # No network call until the authenticated, selected route
                # passes its checks; total deadline includes streaming.
                async with asyncio.timeout(timeout_s):
                    stream = communicate(req.text, req.voice, rate=req.rate, pitch="+0Hz").stream()
                    async with aclosing(stream) as chunks:
                        async for chunk in chunks:
                            if not isinstance(chunk, dict):
                                raise HTTPException(502, "Edge speech returned an invalid chunk")
                            if chunk.get("type") != "audio":
                                continue
                            audio = chunk.get("data")
                            if not isinstance(audio, bytes) or len(audio) > MAX_AUDIO_BYTES - len(data):
                                raise HTTPException(502, "Edge speech returned invalid or oversized audio")
                            data.extend(audio)
                if not _valid_mp3(data):
                    raise HTTPException(502, "Edge speech returned incomplete or invalid audio")
                return Response(content=bytes(data), media_type="audio/mpeg", headers={
                    "X-TTS-Provider": "edge", "X-Voice-Used": req.voice, "Cache-Control": "no-store",
                })
            except TimeoutError:
                raise HTTPException(504, "Edge speech request timed out") from None
            except HTTPException:
                raise
            except Exception:
                logging.warning("Edge speech request failed")
                raise HTTPException(502, "Edge speech request failed") from None

    return router
