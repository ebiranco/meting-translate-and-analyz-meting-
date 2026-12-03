"""Text translation routes backed by the registered translation adapter."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from app.adapters.registry import AdapterRegistry
from app.domain.models import (
    AdapterKind,
    TranslationRequest,
    TranslationResult,
)

router = APIRouter(prefix="/translation", tags=["speech"])


def _adapter(request: Request):
    registry: AdapterRegistry = request.app.state.adapters
    for adapter in registry.of_kind(AdapterKind.TRANSLATION):
        if adapter.descriptor.location.value != "cloud":
            return adapter
    return None


async def _ready(request: Request):
    adapter = _adapter(request)
    if adapter is None:
        raise HTTPException(status_code=503, detail="No translation adapter is registered.")
    if not adapter.is_loaded:
        try:
            await adapter.load()
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(
                status_code=503, detail=f"Translation engine unavailable: {exc}"
            ) from exc
    return adapter


@router.post("", response_model=TranslationResult, summary="Translate one utterance")
async def translate(payload: TranslationRequest, request: Request) -> TranslationResult:
    adapter = await _ready(request)
    return await adapter.translate(payload)


@router.post(
    "/batch",
    response_model=list[TranslationResult],
    summary="Translate a batch in order",
)
async def translate_batch(
    payload: list[TranslationRequest], request: Request
) -> list[TranslationResult]:
    adapter = await _ready(request)
    return await adapter.translate_batch(payload)
