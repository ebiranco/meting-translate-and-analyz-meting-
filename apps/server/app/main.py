"""FastAPI application factory.

Run locally with:

    python -m uvicorn app.main:app --app-dir apps/server --reload

The adapter registry is created empty in Phase 1. Concrete STT, translation,
TTS and audio-router adapters are registered in the next phase.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.adapters.registry import AdapterRegistry
from app.api.router import api_router
from app.api.routes.health import health as health_handler
from app.core.config import Settings, get_settings
from app.db.session import init_db
from app.domain.models import HealthResponse


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        settings.ensure_directories()
        init_db()
        app.state.settings = settings
        registry = AdapterRegistry()
        # Phase 2+: registry.register(FasterWhisperAdapter(...)) and friends.
        app.state.adapters = registry
        await registry.load_all()
        try:
            yield
        finally:
            await registry.unload_all()

    app = FastAPI(
        title=settings.app_name,
        version=settings.version,
        description=(
            "Local-first speech-to-speech translation and meeting assistant. "
            "All local inference runs on CPU."
        ),
        lifespan=lifespan,
    )
    app.state.settings = settings

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(api_router, prefix=settings.api_prefix)

    @app.get("/", tags=["system"], summary="Service metadata")
    async def root() -> dict[str, str]:
        return {
            "service": settings.service_id,
            "version": settings.version,
            "docs": "/docs",
            "health": f"{settings.api_prefix}/health",
        }

    @app.get(
        "/health",
        response_model=HealthResponse,
        include_in_schema=False,
    )
    async def health_alias(request: Request) -> HealthResponse:
        """Unversioned alias used by process supervisors and the Tauri shell."""
        return await health_handler(request)

    return app


app = create_app()
