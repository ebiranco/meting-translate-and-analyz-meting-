"""Standalone component diagnostics.

These endpoints let the UI verify STT, TTS and audio routing *before* a meeting
starts. They deliberately do not create a session or touch the transcript
database: a diagnostic run is disposable.

The STT test accepts raw PCM16 little-endian mono audio as the request body
(``audio/L16``) with the rate supplied as ``?sampleRate=``. The Vite dev server
and the Tauri WebView both send the captured buffer unchanged.
"""

from __future__ import annotations

import time

from fastapi import APIRouter, HTTPException, Query, Request

from app.adapters.base import AdapterUnavailableError, STTAdapter
from app.adapters.registry import AdapterRegistry
from app.adapters.tts.service import HybridTtsService
from app.domain.models import (
    AdapterKind,
    AudioFrame,
    DiagnosticsStatus,
    SttTestResponse,
    TranscriptionRequest,
)

router = APIRouter(prefix="/diagnostics", tags=["diagnostics"])

#: Enough for a 30 second diagnostic phrase at 48 kHz; larger bodies are rejected.
MAX_TEST_SECONDS = 30


def _stt_adapter(request: Request) -> STTAdapter | None:
    registry: AdapterRegistry = request.app.state.adapters
    for adapter in registry.of_kind(AdapterKind.STT):
        if isinstance(adapter, STTAdapter):
            return adapter
    return None


def _tts(request: Request) -> HybridTtsService | None:
    registry: AdapterRegistry = request.app.state.adapters
    for adapter in registry.of_kind(AdapterKind.TTS):
        if isinstance(adapter, HybridTtsService):
            return adapter
    return None


@router.get("", response_model=DiagnosticsStatus, summary="Diagnostics component status")
async def status(request: Request) -> DiagnosticsStatus:
    registry: AdapterRegistry = request.app.state.adapters
    stt = _stt_adapter(request)
    tts = _tts(request)
    audio_adapters = registry.of_kind(AdapterKind.AUDIO_ROUTER)
    audio_available = any(getattr(adapter, "available", False) for adapter in audio_adapters)

    details: list[str] = []
    if stt is None:
        details.append("No STT adapter registered")
    if tts is None:
        details.append("No TTS adapter registered")
    if not audio_available:
        details.append("Audio router unavailable")

    return DiagnosticsStatus(
        stt_available=stt is not None,
        stt_adapter=stt.descriptor.id if stt is not None else None,
        stt_loaded=bool(stt is not None and stt.is_loaded),
        tts_available=tts is not None,
        tts_adapter=tts.descriptor.id if tts is not None else None,
        tts_loaded=bool(tts is not None and tts.is_loaded),
        audio_available=audio_available,
        detail="; ".join(details) if details else None,
    )


@router.post(
    "/stt",
    response_model=SttTestResponse,
    summary="Transcribe one short PCM16 recording",
)
async def test_stt(
    request: Request,
    sample_rate: int = Query(default=16_000, alias="sampleRate", ge=8_000, le=48_000),
    language: str | None = Query(default=None, max_length=16),
) -> SttTestResponse:
    adapter = _stt_adapter(request)
    if adapter is None:
        raise HTTPException(status_code=503, detail="No speech-to-text adapter is registered.")

    data = await request.body()
    if len(data) % 2:
        data = data[:-1]
    if not data:
        raise HTTPException(status_code=400, detail="The request body contains no PCM16 audio.")
    max_bytes = sample_rate * 2 * MAX_TEST_SECONDS
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Diagnostic audio is longer than {MAX_TEST_SECONDS} seconds.",
        )

    if not adapter.is_loaded:
        try:
            await adapter.load()
        except AdapterUnavailableError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except Exception as exc:  # noqa: BLE001 - report a broken engine, never crash
            raise HTTPException(
                status_code=503, detail=f"Speech engine unavailable: {exc}"
            ) from exc

    duration_ms = int(round((len(data) / 2) / sample_rate * 1000))
    started = time.perf_counter()
    try:
        segments = await adapter.transcribe(
            TranscriptionRequest(
                frames=[
                    AudioFrame(
                        data=data,
                        sample_rate=sample_rate,
                        channels=1,
                        timestamp_ms=0,
                    )
                ],
                language=language,
            )
        )
    except AdapterUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    latency_ms = round((time.perf_counter() - started) * 1000, 1)
    text = " ".join(segment.text.strip() for segment in segments if segment.text.strip()).strip()
    detected = segments[0].language if segments else (language or "auto")

    return SttTestResponse(
        text=text,
        language=detected,
        adapter=adapter.descriptor.id,
        duration_ms=duration_ms,
        latency_ms=latency_ms,
        segment_count=len(segments),
        detail=None if text else "The engine returned no text for this recording.",
    )
