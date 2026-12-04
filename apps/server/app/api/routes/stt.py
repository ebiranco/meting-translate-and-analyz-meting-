"""Streaming speech-to-text over WebSocket.

Protocol
--------
Client -> server:
* binary messages: raw PCM16 little-endian, mono, 16 kHz (any frame size)
* text message ``{"type": "stop"}``: flush and close gracefully

Server -> client (JSON, camelCase):
* ``{"type": "ready", ...}`` once the stream is accepted
* ``{"type": "partial"|"final", segmentId, text, language, startMs, endMs,
   confidence, translation?}``
* ``{"type": "error", "message": "..."}`` when no engine is available
"""

from __future__ import annotations

import asyncio
import contextlib

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect

from app.adapters.base import STTAdapter
from app.adapters.registry import AdapterRegistry
from app.core.config import Settings
from app.domain.models import (
    AdapterKind,
    AudioFrame,
    StreamEvent,
    TranscriptionRequest,
)
from app.services.live import LiveTranscriber

router = APIRouter(prefix="/stt", tags=["speech"])


def _stt_adapter(request: Request) -> STTAdapter | None:
    registry: AdapterRegistry = request.app.state.adapters
    for adapter in registry.of_kind(AdapterKind.STT):
        if isinstance(adapter, STTAdapter):
            return adapter
    return None


def _translation_mode(app: object) -> str:
    """Read the persisted translation mode, defaulting to local."""
    runtime = getattr(getattr(app, "state", None), "runtime", None)
    if runtime is None:
        return "local"
    try:
        return runtime.modes().translation.value
    except Exception:  # noqa: BLE001 - settings must never break the socket
        return "local"


def _translator(request: Request, mode: str = "local"):
    """Pick the translation adapter for the active local/cloud mode.

    Cloud is opt-in: it is used only when the runtime mode is ``cloud`` and the
    adapter reports configured credentials. Otherwise the local engine stays in
    charge, so a missing key never breaks live translation.
    """
    registry: AdapterRegistry = request.app.state.adapters
    adapters = list(registry.of_kind(AdapterKind.TRANSLATION))

    if mode == "cloud":
        for adapter in adapters:
            if adapter.descriptor.location.value == "cloud" and getattr(
                adapter, "is_configured", False
            ):
                return adapter

    for adapter in adapters:
        if adapter.descriptor.location.value != "cloud":
            return adapter
    return None


@router.get("/info", summary="STT adapter status")
async def info(request: Request) -> dict[str, object]:
    adapter = _stt_adapter(request)
    if adapter is None:
        return {"available": False, "detail": "No STT adapter is registered."}
    return {
        "available": adapter.is_loaded,
        "adapter": adapter.descriptor.id,
        "name": adapter.descriptor.name,
        "languages": adapter.descriptor.languages,
    }


@router.post("/transcribe", summary="Transcribe buffered PCM16 frames")
async def transcribe(payload: TranscriptionRequest, request: Request) -> list[dict[str, object]]:
    """Non-streaming fallback used by tests and the file importer."""
    adapter = _stt_adapter(request)
    if adapter is None:
        return []
    segments = await adapter.transcribe(payload)
    return [segment.model_dump() for segment in segments]


@router.websocket("/stream")
async def stream(websocket: WebSocket) -> None:
    await websocket.accept()

    request = websocket
    settings: Settings = websocket.app.state.settings
    adapter = _stt_adapter(request)  # type: ignore[arg-type]

    if adapter is None:
        await websocket.send_json(
            StreamEvent(
                type="error",
                message="No speech-to-text engine is available. Install faster-whisper.",
            ).model_dump(by_alias=True)
        )
        await websocket.close(code=1011)
        return

    if not adapter.is_loaded:
        try:
            await adapter.load()
        except Exception as exc:  # noqa: BLE001 - report, do not crash the socket
            await websocket.send_json(
                StreamEvent(type="error", message=f"Speech engine unavailable: {exc}").model_dump(
                    by_alias=True
                )
            )
            await websocket.close(code=1011)
            return

    language = websocket.query_params.get("language")
    target_language = websocket.query_params.get("targetLanguage")
    session_id = websocket.query_params.get("sessionId")

    queue: asyncio.Queue[AudioFrame | None] = asyncio.Queue(maxsize=256)
    elapsed_ms = 0
    frame_ms = max(1, settings.audio_frame_ms)

    async def frames():
        nonlocal elapsed_ms
        while True:
            frame = await queue.get()
            if frame is None:
                return
            yield frame

    async def reader() -> None:
        nonlocal elapsed_ms
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                await queue.put(None)
                return
            data = message.get("bytes")
            if data:
                if len(data) > settings.ws_max_frame_bytes:
                    await queue.put(None)
                    return
                chunk_ms = int(len(data) / 2 / settings.audio_sample_rate * 1000)
                await queue.put(
                    AudioFrame(
                        data=data,
                        sample_rate=settings.audio_sample_rate,
                        channels=1,
                        timestamp_ms=elapsed_ms,
                    )
                )
                elapsed_ms += max(chunk_ms, frame_ms)
                continue
            text = message.get("text") or ""
            if '"stop"' in text:
                await queue.put(None)
                return

    transcriber = LiveTranscriber(
        adapter,
        language=language,
        target_language=target_language,
        session_id=session_id,
        translator=_translator(request, _translation_mode(websocket)),  # type: ignore[arg-type]
        context_window=settings.translation_max_context,
    )

    await websocket.send_json(StreamEvent(type="ready").model_dump(by_alias=True))

    async def producer() -> None:
        async for event in transcriber.run(frames()):
            await websocket.send_json(event.model_dump(by_alias=True))

    read_task = asyncio.create_task(reader())
    write_task = asyncio.create_task(producer())
    try:
        done, pending = await asyncio.wait(
            {read_task, write_task}, return_when=asyncio.FIRST_COMPLETED
        )
        for task in pending:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        for task in done:
            with contextlib.suppress(Exception):
                task.result()
    except WebSocketDisconnect:
        pass
    finally:
        with contextlib.suppress(Exception):
            await websocket.close()
