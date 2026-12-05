"""In-App Orchestrator.

The orchestrator is a **local, deterministic agent**. It does not call a cloud
model: the desktop app must work offline, and meeting data must never leave the
machine. It understands a small command language, reads and writes the SQLite
``Progress`` table, and persists runtime preferences (for example the TTS voice)
in ``setting_overrides``.

Swapping this for a local LLM later only requires replacing :func:`chat`; the
API routes and the dashboard keep the same contract.
"""

from __future__ import annotations

import re

from app.db.models import Progress, ProgressReport, SettingOverride
from app.db.session import session_scope
from app.domain.models import (
    OrchestratorChatResponse,
    ProgressReportEntry,
    ProgressSnapshot,
    ProgressUpdate,
    utc_now,
)

_PHASE_RE = re.compile(r"\bphase\s*(?:to|=|:)?\s*([1-4])\b", re.IGNORECASE)
_PERCENT_RE = re.compile(r"\b(\d{1,3})\s*%")
_VOICE_RE = re.compile(
    r"\bvoice\s*(?:to|as|=|:)\s*([A-Za-z0-9][A-Za-z0-9._-]*)",
    re.IGNORECASE,
)

# Language names accepted by the orchestrator, mapped to BCP-47 tags.
_LANGUAGE_NAMES = {
    "english": "en",
    "persian": "fa",
    "farsi": "fa",
    "spanish": "es",
    "french": "fr",
    "german": "de",
    "portuguese": "pt",
    "arabic": "ar",
    "chinese": "zh",
    "japanese": "ja",
    "korean": "ko",
    "hindi": "hi",
    "auto": "auto",
}

_SOURCE_LANG_RE = re.compile(
    r"\bset\s+(?:the\s+)?source\s+language\s+(?:to|=)\s+([a-zA-Z]+(?:\s+[a-zA-Z]+)*)",
    re.IGNORECASE,
)
_TARGET_LANG_RE = re.compile(
    r"\bset\s+(?:the\s+)?target\s+language\s+(?:to|=)\s+([a-zA-Z]+(?:\s+[a-zA-Z]+)*)",
    re.IGNORECASE,
)
_MIX_RE = re.compile(
    r"\bset\s+(my\s+|their\s+)?(translated|original|cloned)\s+(?:voice\s+)?volume\s+(?:to|=)\s+(\d{1,3})\s*%",
    re.IGNORECASE,
)
_MIX_KEYS = {
    ("my", "translated"): "mix_my_translated",
    ("my", "original"): "mix_my_original",
    ("their", "cloned"): "mix_their_cloned",
    ("their", "original"): "mix_their_original",
}

_BCP47_RE = re.compile(r"^(?:auto|[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*)$")

_HELP = (
    "I am the local VoxLink orchestrator. I can:\n"
    '• give a progress report — try "Give me a progress report"\n'
    '• move the phase — "Set phase to 3"\n'
    '• set completion — "Set progress to 60%"\n'
    '• change the voice — "Change the TTS voice to en_US-amy-medium"\n'
    '• switch TTS mode — "Use cloud clone" or "Use local Piper"\n'
    '• set a language — "Set source language to Persian" or "Set target language to en"\n'
    '• set a mix volume — "Set translated voice volume to 80%"\n'
    "I only read and write the local SQLite database; nothing leaves this machine."
)


def _get_or_create(session) -> Progress:  # type: ignore[no-untyped-def]
    row = session.get(Progress, 1)
    if row is None:
        row = Progress(id=1, phase=1, percent_complete=0, summary="")
        session.add(row)
        session.flush()
    return row


def _snapshot(row: Progress) -> ProgressSnapshot:
    return ProgressSnapshot(
        phase=row.phase,
        percent_complete=row.percent_complete,
        summary=row.summary,
        updated_at=row.updated_at,
    )


def get_progress() -> ProgressSnapshot:
    """Return the singleton progress row, creating it on first use."""
    with session_scope() as session:
        return _snapshot(_get_or_create(session))


def update_progress(update: ProgressUpdate) -> ProgressSnapshot:
    """Apply a partial update and append an audit entry when something changed."""
    with session_scope() as session:
        row = _get_or_create(session)
        changes: list[str] = []

        if update.phase is not None and update.phase != row.phase:
            row.phase = update.phase
            changes.append(f"phase -> {update.phase}")
        if update.percent_complete is not None and update.percent_complete != row.percent_complete:
            row.percent_complete = update.percent_complete
            changes.append(f"progress -> {update.percent_complete}%")
        if update.summary is not None:
            row.summary = update.summary.strip()
            changes.append("summary updated")

        if changes:
            row.updated_at = utc_now()
            body = update.summary.strip() if update.summary is not None else "; ".join(changes)
            session.add(
                ProgressReport(
                    phase=row.phase,
                    percent_complete=row.percent_complete,
                    body=body,
                )
            )
        session.flush()
        return _snapshot(row)


def list_reports(limit: int = 20) -> list[ProgressReportEntry]:
    """Return the most recent reports, newest first."""
    limit = max(1, min(limit, 100))
    with session_scope() as session:
        rows = (
            session.query(ProgressReport)
            .order_by(ProgressReport.created_at.desc())
            .limit(limit)
            .all()
        )
        return [
            ProgressReportEntry(
                id=row.id,
                phase=row.phase,
                percent_complete=row.percent_complete,
                body=row.body,
                created_at=row.created_at,
            )
            for row in rows
        ]


def _set_override(key: str, value: str) -> None:
    with session_scope() as session:
        row = session.get(SettingOverride, key)
        if row is None:
            session.add(SettingOverride(key=key, value=value))
        else:
            row.value = value
            row.updated_at = utc_now()


def get_overrides() -> dict[str, str]:
    """Read persisted orchestrator preferences (empty when none are set)."""
    with session_scope() as session:
        rows = session.query(SettingOverride).all()
        return {row.key: row.value for row in rows}


def set_override(key: str, value: str) -> None:
    """Persist one runtime preference (public entry point for the settings API)."""
    _set_override(key, value)


def _status_reply(progress: ProgressSnapshot) -> str:
    summary = progress.summary.strip() or "No summary recorded yet."
    return (
        f"Phase {progress.phase} of 4 — {progress.percent_complete}% complete.\n"
        f"Summary: {summary}\n"
        f"Updated: {progress.updated_at.isoformat()}"
    )


def chat(message: str) -> OrchestratorChatResponse:
    """Handle one dashboard message and return the reply plus fresh progress."""
    text = message.strip()
    lowered = text.lower()

    if lowered in {"help", "?", "commands"} or "what can you do" in lowered:
        return OrchestratorChatResponse(reply=_HELP, intent="help", progress=get_progress())

    # TTS mode first: "use cloud clone" also contains the word "voice" in some phrasings.
    if "cloud" in lowered and ("clone" in lowered or "tts" in lowered):
        _set_override("tts_mode", "cloud-clone")
        return OrchestratorChatResponse(
            reply=(
                "TTS mode saved as cloud-clone. It stays opt-in: the Piper fallback "
                "is used whenever credentials are missing or the provider fails."
            ),
            intent="set_tts_mode",
            progress=get_progress(),
            actions=["tts_mode=cloud-clone"],
        )
    if "local" in lowered and ("piper" in lowered or "tts" in lowered):
        _set_override("tts_mode", "local")
        return OrchestratorChatResponse(
            reply="TTS mode saved as local. Piper stays fully offline.",
            intent="set_tts_mode",
            progress=get_progress(),
            actions=["tts_mode=local"],
        )

    voice = _VOICE_RE.search(text)
    if voice and any(word in lowered for word in ("tts", "piper", "voice")):
        value = voice.group(1)
        _set_override("tts_voice", value)
        return OrchestratorChatResponse(
            reply=(
                f"Saved TTS voice '{value}'. The adapter reads it when it next loads, "
                "so it applies to the next session. Local Piper remains the default."
            ),
            intent="set_tts_voice",
            progress=get_progress(),
            actions=[f"tts_voice={value}"],
        )
    if "tts voice" in lowered or "piper voice" in lowered:
        return OrchestratorChatResponse(
            reply=(
                'Tell me the voice id, for example: "Change the TTS voice to en_US-amy-medium".'
            ),
            intent="set_tts_voice",
            progress=get_progress(),
        )

    source_match = _SOURCE_LANG_RE.search(text)
    target_match = _TARGET_LANG_RE.search(text)
    lang_match = source_match or target_match
    if lang_match:
        side = "source" if lang_match is source_match else "target"
        raw = lang_match.group(1).strip().lower()
        key = f"{side}_language"
        tag = _LANGUAGE_NAMES.get(raw, raw)
        if not _BCP47_RE.fullmatch(tag):
            return OrchestratorChatResponse(
                reply=(
                    f"I don't recognise the language '{raw}'. "
                    "Use a BCP-47 tag such as 'en', 'pt-BR' or 'fa'."
                ),
                intent="unknown",
                progress=get_progress(),
            )
        _set_override(key, tag)
        return OrchestratorChatResponse(
            reply=f"{side.capitalize()} language set to {tag}.",
            intent=f"set_{side}_language",
            progress=get_progress(),
            actions=[f"{key}={tag}"],
        )

    mix_match = _MIX_RE.search(text)
    if mix_match:
        side_word = (mix_match.group(1) or "my ").strip()  # "my" or "their"
        kind = mix_match.group(2)  # "translated" | "original" | "cloned"
        percent = min(100, max(0, int(mix_match.group(3)))) / 100.0
        key = _MIX_KEYS.get((side_word, kind))
        if key is None:
            return OrchestratorChatResponse(
                reply=(
                    "I can set 'my translated/original voice volume' or "
                    "'their cloned/original voice volume' to a percentage."
                ),
                intent="unknown",
                progress=get_progress(),
            )
        _set_override(key, str(percent))
        return OrchestratorChatResponse(
            reply=f"{side_word} {kind} voice volume set to {int(percent * 100)}%.",
            intent=f"set_{key}",
            progress=get_progress(),
            actions=[f"{key}={percent}"],
        )

    phase_match = _PHASE_RE.search(text)
    if phase_match and "phase" in lowered:
        phase = int(phase_match.group(1))
        progress = update_progress(ProgressUpdate(phase=phase))
        return OrchestratorChatResponse(
            reply=f"Phase set to {phase} of 4. Progress is {progress.percent_complete}%.",
            intent="set_phase",
            progress=progress,
            actions=[f"phase={phase}"],
        )

    percent_match = _PERCENT_RE.search(text)
    if percent_match and any(
        word in lowered for word in ("progress", "percent", "complete", "set", "update", "done")
    ):
        percent = min(100, max(0, int(percent_match.group(1))))
        progress = update_progress(ProgressUpdate(percent_complete=percent))
        return OrchestratorChatResponse(
            reply=f"Progress set to {percent}% (phase {progress.phase} of 4).",
            intent="set_progress",
            progress=progress,
            actions=[f"percent_complete={percent}"],
        )

    if any(
        phrase in lowered for phrase in ("progress", "status", "report", "where are we", "how far")
    ):
        progress = get_progress()
        return OrchestratorChatResponse(
            reply=_status_reply(progress), intent="status", progress=progress
        )

    progress = get_progress()
    return OrchestratorChatResponse(
        reply=(
            "I did not recognise that command. "
            'Try "Give me a progress report", "Set phase to 3", '
            '"Set progress to 60%" or "Change the TTS voice to en_US-amy-medium".\n'
            f"Current status: phase {progress.phase} of 4, {progress.percent_complete}%."
        ),
        intent="unknown",
        progress=progress,
    )


__all__ = [
    "chat",
    "get_overrides",
    "get_progress",
    "list_reports",
    "set_override",
    "update_progress",
]
