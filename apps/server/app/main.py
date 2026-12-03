"""FastAPI application factory.

Run locally with:

    python -m uvicorn app.main:app --app-dir apps/server --reload

Adapters are constructed by :mod:`app.adapters.factory`; a missing engine or
model never stops the app from starting.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.adapters.factory import build_adapters
from app.adapters.registry import AdapterRegistry
from app.adapters.tts.service import HybridTtsService
from app.api.router import api_router
from app.api.routes.health import health as health_handler
from app.core.config import Settings, get_settings
from app.db.session import init_db
from app.domain.models import AdapterKind, HealthResponse
from app.services.runtime import RuntimeSettings

logger = logging.getLogger("voxlink")


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        settings.ensure_directories()
        init_db()
        app.state.settings = settings

        bundle = build_adapters(settings)
        registry = AdapterRegistry(bundle.adapters)
        app.state.adapters = registry
        app.state.adapter_errors = list(bundle.errors)

        for kind in AdapterKind:
            for adapter in registry.of_kind(kind):
                # Heavy STT/TTS models stay lazy unless explicitly preloaded:
                # the app must start (and tests must pass) without weights.
                if not settings.preload_models and kind in {AdapterKind.STT, AdapterKind.TTS}:
                    continue
                try:
                    await adapter.load()
                except Exception as exc:  # noqa: BLE001 - degrade, never crash
                    app.state.adapter_errors.append(
                        f"{adapter.descriptor.id}: {type(exc).__name__}: {exc}"
                    )
                    logger.warning("adapter %s failed to load: %s", adapter.descriptor.id, exc)

        tts = bundle.tts if isinstance(bundle.tts, HybridTtsService) else None
        runtime = RuntimeSettings(settings, tts)
        runtime.apply_from_db()
        app.state.runtime = runtime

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
