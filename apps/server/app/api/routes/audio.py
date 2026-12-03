"""Audio device discovery and routing routes."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from app.adapters.audio.wasapi import WasapiAudioRouter
from app.adapters.registry import AdapterRegistry
from app.domain.models import (
    AdapterKind,
    AudioDevicesResponse,
    AudioRoute,
    VoiceMeeterStatus,
)

router = APIRouter(prefix="/audio", tags=["audio"])


def _audio_router(request: Request) -> WasapiAudioRouter | None:
    registry: AdapterRegistry = request.app.state.adapters
    for adapter in registry.of_kind(AdapterKind.AUDIO_ROUTER):
        if isinstance(adapter, WasapiAudioRouter):
            return adapter
    return None


@router.get(
    "/devices",
    response_model=AudioDevicesResponse,
    summary="List capture, playback and loopback devices",
)
async def list_devices(request: Request) -> AudioDevicesResponse:
    """Return WASAPI endpoints, or an empty list with a reason when unavailable."""
    audio = _audio_router(request)
    if audio is None:
        return AudioDevicesResponse(
            available=False,
            detail="Audio router is not registered.",
        )
    return await audio.devices()


@router.get(
    "/voicemeeter",
    response_model=VoiceMeeterStatus,
    summary="Check for VoiceMeeter / VB-Audio virtual endpoints",
)
async def voicemeeter(request: Request) -> VoiceMeeterStatus:
    audio = _audio_router(request)
    if audio is None:
        return VoiceMeeterStatus(
            detected=False,
            detail="Audio router is not registered.",
        )
    return await audio.voicemeeter_status()


@router.post(
    "/routes",
    status_code=202,
    summary="Start an audio route",
)
async def start_route(route: AudioRoute, request: Request) -> dict[str, str]:
    audio = _audio_router(request)
    if audio is None:
        raise HTTPException(status_code=503, detail="Audio router is not registered.")
    try:
        await audio.start_route(route)
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"status": "started", "route": route.id}


@router.delete(
    "/routes/{route_id}",
    status_code=204,
    summary="Stop an audio route",
)
async def stop_route(route_id: str, request: Request) -> None:
    audio = _audio_router(request)
    if audio is None:
        raise HTTPException(status_code=503, detail="Audio router is not registered.")
    await audio.stop_route(route_id)
