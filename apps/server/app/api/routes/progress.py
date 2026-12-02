"""Progress routes for the In-App Orchestrator dashboard."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Query

from app.domain.models import ProgressReportEntry, ProgressSnapshot, ProgressUpdate
from app.services import orchestrator

router = APIRouter(prefix="/progress", tags=["orchestrator"])


@router.get(
    "",
    response_model=ProgressSnapshot,
    summary="Current build progress",
)
async def read_progress() -> ProgressSnapshot:
    """Return the singleton progress row (phase, percentage, summary)."""
    return await asyncio.to_thread(orchestrator.get_progress)


@router.put(
    "",
    response_model=ProgressSnapshot,
    summary="Update build progress",
)
async def write_progress(update: ProgressUpdate) -> ProgressSnapshot:
    """Apply a partial update and append an audit entry.

    The orchestrator uses the same service; the endpoint exists so the UI (or a
    future local agent) can update progress without going through chat.
    """
    return await asyncio.to_thread(orchestrator.update_progress, update)


@router.get(
    "/reports",
    response_model=list[ProgressReportEntry],
    summary="Recent progress reports",
)
async def read_reports(
    limit: int = Query(default=20, ge=1, le=100),
) -> list[ProgressReportEntry]:
    """Return the newest progress reports first."""
    return await asyncio.to_thread(orchestrator.list_reports, limit)
