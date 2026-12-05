"""Runtime settings routes.

Writes go through the shared :class:`RuntimeSettings`, which pushes the new
value into the running TTS adapter immediately. The orchestrator chat uses the
same path, so the UI and chat can never disagree about the active voice.
"""

from __future__ import annotations

import asyncio
import math
import re

from fastapi import APIRouter, HTTPException, Request

from app.domain.models import SettingsView, SettingUpdate
from app.services import orchestrator
from app.services.runtime import SETTING_KEYS, RuntimeSettings

router = APIRouter(prefix="/settings", tags=["settings"])

_LANGUAGE_TAG_RE = re.compile(r"^(?:auto|[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*)$")
_LANGUAGE_KEYS = frozenset({"source_language", "target_language"})
_MIX_KEYS = frozenset(
    {"mix_my_translated", "mix_my_original", "mix_their_cloned", "mix_their_original"}
)


def _runtime(request: Request) -> RuntimeSettings:
    runtime = getattr(request.app.state, "runtime", None)
    if runtime is None:
        raise HTTPException(status_code=503, detail="Runtime settings are not ready.")
    return runtime


def _is_valid_language_tag(value: str) -> bool:
    """BCP-47 language tag, e.g. ``en``, ``pt-BR``, ``fa`` or ``auto``."""
    return bool(_LANGUAGE_TAG_RE.fullmatch(value))


def _is_valid_mix(value: str) -> bool:
    """A mix volume must be a finite number in the 0-1 range."""
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return False
    return math.isfinite(parsed) and 0.0 <= parsed <= 1.0


@router.get("", response_model=SettingsView, summary="Effective runtime settings")
async def read_settings(request: Request) -> SettingsView:
    return _runtime(request).view()


@router.put("/{key}", response_model=SettingsView, summary="Update one setting")
async def write_setting(key: str, payload: SettingUpdate, request: Request) -> SettingsView:
    if key not in SETTING_KEYS:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown setting '{key}'. Allowed: {sorted(SETTING_KEYS)}",
        )
    if key == "tts_mode" and payload.value not in {"local", "cloud-clone"}:
        raise HTTPException(status_code=400, detail="tts_mode must be 'local' or 'cloud-clone'.")
    if key.endswith("_mode") and key != "tts_mode" and payload.value not in {"local", "cloud"}:
        raise HTTPException(status_code=400, detail=f"{key} must be 'local' or 'cloud'.")
    if key in _LANGUAGE_KEYS and not _is_valid_language_tag(payload.value):
        raise HTTPException(
            status_code=400,
            detail=f"{key} must be a BCP-47 language tag (for example 'en' or 'pt-BR').",
        )
    if key in _MIX_KEYS and not _is_valid_mix(payload.value):
        raise HTTPException(status_code=400, detail=f"{key} must be a number between 0 and 1.")
    await asyncio.to_thread(orchestrator.set_override, key, payload.value)
    runtime = _runtime(request)
    await asyncio.to_thread(runtime.apply_from_db)
    return runtime.view()
