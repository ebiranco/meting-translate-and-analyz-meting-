"""Orchestrator chat route.

Connects the dashboard chat to the local orchestrator service. The service is
deterministic and offline: it reads and writes the SQLite ``Progress`` table and
persisted preferences, never a cloud model. When the reply changes TTS settings,
the runtime pushes them into the live adapter immediately.
"""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Request

from app.domain.models import OrchestratorChatRequest, OrchestratorChatResponse
from app.services import orchestrator

router = APIRouter(prefix="/orchestrator", tags=["orchestrator"])

_TTS_INTENTS = {"set_tts_mode", "set_tts_voice"}


@router.post(
    "/chat",
    response_model=OrchestratorChatResponse,
    summary="Send a message to the local orchestrator",
)
async def chat(payload: OrchestratorChatRequest, request: Request) -> OrchestratorChatResponse:
    """Handle one dashboard message and return the reply plus fresh progress."""
    response = await asyncio.to_thread(orchestrator.chat, payload.message)
    if response.intent in _TTS_INTENTS:
        runtime = getattr(request.app.state, "runtime", None)
        if runtime is not None:
            # Push the new voice/mode into the live adapter immediately.
            await asyncio.to_thread(runtime.apply_from_db)
    return response
