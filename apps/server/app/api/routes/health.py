"""Health-check routes."""

from __future__ import annotations

from fastapi import APIRouter, Request

from app.adapters.registry import AdapterRegistry
from app.core.config import Settings
from app.domain.models import (
    AdapterInventory,
    HealthCheck,
    HealthResponse,
    HealthStatus,
)

router = APIRouter(tags=["system"])


def _registry(request: Request) -> AdapterRegistry:
    registry = getattr(request.app.state, "adapters", None)
    return registry if registry is not None else AdapterRegistry()


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Service and adapter health",
)
async def health(request: Request) -> HealthResponse:
    """Report process health plus the adapters currently loaded.

    Phase 1 registers no concrete adapters, so empty inventories are expected
    and still count as healthy: the service itself is answering.
    """
    settings: Settings = request.app.state.settings
    registry = _registry(request)
    inventory: AdapterInventory = registry.inventory()

    registered = sum(
        len(ids)
        for ids in (
            inventory.stt,
            inventory.translation,
            inventory.tts,
            inventory.audio_router,
        )
    )
    checks = [
        HealthCheck(
            name="adapters",
            status=HealthStatus.OK,
            detail=f"{registered} adapter(s) registered",
        ),
        HealthCheck(
            name="storage",
            status=HealthStatus.OK if settings.data_dir.exists() else HealthStatus.DEGRADED,
            detail=str(settings.data_dir),
        ),
    ]
    status = (
        HealthStatus.OK
        if all(check.status is HealthStatus.OK for check in checks)
        else HealthStatus.DEGRADED
    )

    return HealthResponse(
        status=status,
        service=settings.service_id,
        version=settings.version,
        environment=settings.environment,
        device=settings.device,
        adapters=inventory,
        checks=checks,
    )
