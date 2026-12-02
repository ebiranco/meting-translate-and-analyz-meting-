"""Orchestrator chat route.

Connects the dashboard chat to the local orchestrator service. The service is
deterministic and offline: it reads and writes the SQLite ``Progress`` table and
persisted preferences, never a cloud model.
"""

from __future__ import annotations

import asyncio

from fastapi import APIRouter

from app.domain.models import OrchestratorChatRequest, OrchestratorChatResponse
from app.services import orchestrator

router = APIRouter(prefix="/orchestrator", tags=["orchestrator"])


@router.post(
    "/chat",
    response_model=OrchestratorChatResponse,
    summary="Send a message to the local orchestrator",
)
async def chat(payload: OrchestratorChatRequest) -> OrchestratorChatResponse:
    """Handle one dashboard message and return the reply plus fresh progress."""
    return await asyncio.to_thread(orchestrator.chat, payload.message)
