"""Text-to-speech routes.

``/tts/speak`` streams raw PCM16 (16-bit little-endian) so the browser can feed
an AudioBuffer and start playback before synthesis finishes. The hybrid service
falls back to Piper when cloud cloning is unavailable.
"""

from __future__ import annotations

from collections.abc import AsyncIterator

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from app.adapters.registry import AdapterRegistry
from app.adapters.tts.service import HybridTtsService
from app.domain.models import AdapterKind, SpeechRequest

router = APIRouter(prefix="/tts", tags=["speech"])


def _tts(request: Request) -> HybridTtsService | None:
    registry: AdapterRegistry = request.app.state.adapters
    for adapter in registry.of_kind(AdapterKind.TTS):
        if isinstance(adapter, HybridTtsService):
            return adapter
    return None


@router.get("/voices", summary="List available TTS voices")
async def list_voices(request: Request) -> dict[str, list[str]]:
    service = _tts(request)
    if service is None:
        return {"voices": []}
    return {"voices": await service.list_voices()}


@router.post("/speak", summary="Synthesize speech as PCM16")
async def speak(payload: SpeechRequest, request: Request) -> StreamingResponse:
    service = _tts(request)
    if service is None:
        raise HTTPException(status_code=503, detail="No TTS adapter is registered.")
    if not service.is_loaded:
        try:
            await service.load()
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=503, detail=f"Voice engine unavailable: {exc}") from exc

    async def chunks() -> AsyncIterator[bytes]:
        async for chunk in service.synthesize(payload):
            yield chunk

    return StreamingResponse(
        chunks(),
        media_type="audio/L16",
        headers={
            "X-Sample-Rate": str(payload.sample_rate),
            "X-Channels": "1",
            "X-Bits-Per-Sample": "16",
            "Cache-Control": "no-store",
        },
    )
