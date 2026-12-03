"""Versioned API router."""

from fastapi import APIRouter

from app.api.routes import (
    audio,
    diagnostics,
    health,
    orchestrator,
    progress,
    sessions,
    settings,
    stt,
    translation,
    tts,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(progress.router)
api_router.include_router(orchestrator.router)
api_router.include_router(audio.router)
api_router.include_router(diagnostics.router)
api_router.include_router(stt.router)
api_router.include_router(translation.router)
api_router.include_router(tts.router)
api_router.include_router(sessions.router)
api_router.include_router(settings.router)

__all__ = ["api_router"]
