"""Meeting sessions, bilingual transcripts and reports."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, Query, Request

from app.adapters.registry import AdapterRegistry
from app.db import repository
from app.domain.models import (
    AdapterKind,
    ExportResponse,
    ReportView,
    SegmentCreate,
    SessionCreate,
    SessionDetail,
    SessionView,
    TranscriptPair,
    TranslationRequest,
    TranslationResult,
)
from app.services import summarizer

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _translator(request: Request):
    registry: AdapterRegistry = request.app.state.adapters
    for adapter in registry.of_kind(AdapterKind.TRANSLATION):
        if adapter.descriptor.location.value != "cloud":
            return adapter
    return None


@router.get("", response_model=list[SessionView], summary="List meeting sessions")
async def list_sessions(limit: int = Query(default=50, ge=1, le=200)) -> list[SessionView]:
    return await asyncio.to_thread(repository.list_sessions, limit)


@router.post("", response_model=SessionView, status_code=201, summary="Start a session")
async def create_session(payload: SessionCreate) -> SessionView:
    return await asyncio.to_thread(
        repository.create_session,
        payload.title,
        payload.source_language,
        payload.target_language,
    )


@router.get("/{session_id}", response_model=SessionDetail, summary="Session detail")
async def get_session(session_id: str) -> SessionDetail:
    session = await asyncio.to_thread(repository.get_session, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    pairs = await asyncio.to_thread(repository.list_pairs, session_id)
    report = await asyncio.to_thread(repository.get_report, session_id)
    return SessionDetail(session=session, pairs=pairs, report=report)


@router.post("/{session_id}/end", response_model=SessionView, summary="End a session")
async def end_session(session_id: str) -> SessionView:
    session = await asyncio.to_thread(repository.end_session, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return session


@router.delete("/{session_id}", status_code=204, summary="Delete a session")
async def delete_session(session_id: str) -> None:
    deleted = await asyncio.to_thread(repository.delete_session, session_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Session not found")


@router.post(
    "/{session_id}/segments",
    response_model=TranscriptPair,
    summary="Append a transcript line and translate it",
)
async def add_segment(
    session_id: str,
    payload: SegmentCreate,
    request: Request,
) -> TranscriptPair:
    session = await asyncio.to_thread(repository.get_session, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    translation: TranslationResult | None = None
    translator = _translator(request)
    if translator is not None and not translator.is_loaded:
        try:
            await translator.load()
        except Exception:  # noqa: BLE001 - fall back to storing the source line
            translator = None
    if translator is not None and session.target_language not in {"auto", payload.language}:
        try:
            translation = await translator.translate(
                TranslationRequest(
                    text=payload.text,
                    source_language=payload.language,
                    target_language=session.target_language,
                )
            )
        except Exception:  # noqa: BLE001 - a translation failure must not lose the line
            translation = None

    pair = await asyncio.to_thread(
        repository.add_segment,
        session_id,
        payload.text,
        payload.language,
        payload.start_ms,
        payload.end_ms,
        payload.speaker,
        payload.confidence,
        translation,
    )
    if pair is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return pair


@router.get("/{session_id}/pairs", response_model=list[TranscriptPair], summary="Bilingual lines")
async def list_pairs(
    session_id: str,
    target_language: str | None = Query(default=None),
) -> list[TranscriptPair]:
    return await asyncio.to_thread(repository.list_pairs, session_id, target_language)


@router.post("/{session_id}/report", response_model=ReportView, summary="Generate the report")
async def generate_report(session_id: str) -> ReportView:
    report = await asyncio.to_thread(summarizer.generate_report, session_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return report


@router.get("/{session_id}/report", response_model=ReportView, summary="Read the report")
async def get_report(session_id: str) -> ReportView:
    report = await asyncio.to_thread(repository.get_report, session_id)
    if report is None:
        raise HTTPException(status_code=404, detail="No report for this session")
    return report


@router.get("/{session_id}/export", response_model=ExportResponse, summary="Export Markdown")
async def export_session(session_id: str) -> ExportResponse:
    result = await asyncio.to_thread(repository.export_markdown, session_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Session not found")
    filename, markdown = result
    return ExportResponse(filename=filename, markdown=markdown)
