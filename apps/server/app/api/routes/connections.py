"""Cloud connection state and connectivity probes.

``GET /connections`` reports which capabilities have credentials without ever
returning the secret. The two POST routes run read-only probes; a failure is a
normal result payload, never a 500, so the UI can show a per-provider badge.
"""

from __future__ import annotations

from fastapi import APIRouter, Request

from app.core.config import Settings
from app.domain.models import (
    ConnectionState,
    ConnectionTestAllResponse,
    ConnectionTestRequest,
    ConnectionTestResult,
)
from app.services import connections as service

router = APIRouter(prefix="/connections", tags=["settings"])


def _settings(request: Request) -> Settings:
    return request.app.state.settings


@router.get("", response_model=list[ConnectionState], summary="Cloud credential status")
async def list_connections(request: Request) -> list[ConnectionState]:
    return service.connection_states(_settings(request))


@router.post("/test", response_model=ConnectionTestResult, summary="Probe one provider")
async def test_one(payload: ConnectionTestRequest, request: Request) -> ConnectionTestResult:
    return await service.test_connection(payload, _settings(request))


@router.post(
    "/test-all",
    response_model=ConnectionTestAllResponse,
    summary="Probe every configured provider",
)
async def test_all(request: Request) -> ConnectionTestAllResponse:
    return await service.test_all(_settings(request))


__all__ = ["router"]
