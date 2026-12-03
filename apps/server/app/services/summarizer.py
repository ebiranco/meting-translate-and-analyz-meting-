"""Deterministic bilingual report summarizer.

Offline, no-model, no-network. Grounded entirely in the transcript.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

from app.domain.models import ReportView, TranscriptPair


def _split_sentences(text: str) -> list[str]:
    """Split text into sentences on . ! ? or newline."""
    parts = re.split(r"[.!?]\s*|\n", text)
    return [p.strip() for p in parts if p.strip()]


def _has_decision_cue(sentence: str) -> bool:
    """Check if a sentence contains a decision cue (EN/PT/ES)."""
    lowered = sentence.lower()
    cues = {
        "decided",
        "agreed",
        "approved",
        "will go with",
        "final",
        "we'll",
        "let's",
        "vamos",
        "decidido",
        "aprovado",
    }
    return any(cue in lowered for cue in cues)


def _has_obligation_cue(sentence: str) -> bool:
    """Check if a sentence contains an obligation cue (EN/PT/ES)."""
    lowered = sentence.lower()
    cues = {
        "need to",
        "must",
        "should",
        "todo",
        "action",
        "follow up",
        "send",
        "prepare",
        "review",
        "schedule",
        "assign",
        "vou",
        "precisa",
        "enviar",
        "revisar",
    }
    return any(cue in lowered for cue in cues)


def _extract_due_date(sentence: str) -> str | None:
    """Extract a due-date token from a sentence, if any."""
    # "by <date>"
    m = re.search(
        r"\bby\s+([A-Za-z]+\s?\d*|\d{1,2}/\d{1,2}/\d{2,4}|\d{2,4}-\d{1,2}-\d{1,2})",
        sentence,
        re.IGNORECASE,
    )
    if m:
        return m.group(1).strip()
    # today / tomorrow / monday
    for token in ("today", "tomorrow", "monday"):
        if re.search(rf"\b{token}\b", sentence, re.IGNORECASE):
            return token
    return None


def _owner_from_sentence(sentence: str, speakers: set[str]) -> str | None:
    """Heuristic: leading capitalized participant name, else None."""
    for spk in speakers:
        cap = spk.capitalize()
        if sentence.startswith(cap) or sentence.startswith(spk):
            return spk
        first_word = sentence.split()[0] if sentence.split() else ""
        if first_word == cap or first_word == spk:
            return spk
    return None


def summarize(
    pairs: list[TranscriptPair],
    *,
    title: str,
    duration_ms: int = 0,
    translator: Callable[[str], str | None] | None = None,
) -> tuple[str, list[str], list[dict]]:
    """Deterministic bilingual report summarizer.

    Returns (summary, decisions, action_items) where action_items are dicts
    {"text","owner","due_date","done"}.
    """
    # --- empty transcript ---
    if not pairs:
        summary = "No transcript was captured for this session."
        if translator is not None:
            translated = translator(summary)
            if translated is not None:
                summary = summary + "\nâ€” " + translated
        return summary, [], []

    # --- collect sentences from source texts ---
    all_sentences: list[str] = []
    for pair in pairs:
        all_sentences.extend(_split_sentences(pair.source_text))

    # --- unique speakers (!= "unknown") ---
    speakers: set[str] = set()
    for pair in pairs:
        if pair.speaker != "unknown":
            speakers.add(pair.speaker)

    # --- meaningful sentences (>= 12 chars) ---
    meaningful = [s for s in all_sentences if len(s) >= 12]

    # --- deduplicate, sort by length descending ---
    seen: set[str] = set()
    unique: list[str] = []
    for s in meaningful:
        if s not in seen:
            seen.add(s)
            unique.append(s)
    unique.sort(key=len, reverse=True)

    # --- build summary (2-4 sentences, under 600 chars) ---
    # Take up to 4 longest unique sentences; embed participant/line info
    selected = unique[:4]

    participant_str = ", ".join(sorted(speakers)) if speakers else ""
    line_count_tag = f" ({len(pairs)} utterances)"

    if not selected:
        summary = "No transcript was captured for this session."
    else:
        # Build 2-4 sentences from the selected transcript lines.
        # First sentence leads with participant info + longest content line.
        sentences_build: list[str] = []

        if participant_str:
            # Prepend participant mention + line count to the first sentence
            sentences_build.append(participant_str + line_count_tag + " ")

        if selected:
            first_content = selected[0]
            # If we already placed participant info, just append the content sentence.
            # Ensure the content sentence ends with a period.
            if not first_content.endswith("."):
                first_content = first_content + "."
            sentences_build.append(first_content)

            # Add up to 2 more content sentences from the remaining selection
            for i in range(1, min(3, len(selected))):
                s = selected[i]
                if not s.endswith("."):
                    s = s + "."
                # Avoid duplicating content that already appeared
                if s not in sentences_build:
                    sentences_build.append(s)

            # Ensure we have at least 2 sentences (content sentences, not just participant label)
            while len(sentences_build) < 2 and len(selected) > len(sentences_build) - 1:
                candidate = selected[len(sentences_build) - 1 if len(sentences_build) >= 1 else 0]
                if not candidate.endswith("."):
                    candidate = candidate + "."
                if candidate not in sentences_build:
                    sentences_build.append(candidate)

        # Join into 2-4 sentences
        summary = ". ".join(sentences_build)
        if not summary.endswith("."):
            summary += "."

        # Trim to under 600 characters
        if len(summary) > 600:
            summary = summary[:597] + "..."

    # --- apply translator to summary ---
    if translator is not None:
        translated = translator(summary)
        if translated is not None:
            summary = summary + "\nâ€” " + translated

    # --- build decisions (max 6, deduped) ---
    decisions: list[str] = []
    for s in unique:
        if _has_decision_cue(s) and len(s) >= 12:
            if s not in decisions:
                decisions.append(s)
                if len(decisions) >= 6:
                    break

    # --- build action items (max 8, done=False) ---
    action_items: list[dict[str, Any]] = []
    for s in unique:
        if _has_obligation_cue(s) and len(s) >= 12:
            owner = _owner_from_sentence(s, speakers)
            due_date = _extract_due_date(s)
            action_items.append(
                {
                    "text": s,
                    "owner": owner,
                    "due_date": due_date,
                    "done": False,
                }
            )
            if len(action_items) >= 8:
                break

    # Re-apply translator to summary (already done, but keep ordering clear)
    if translator is not None:
        translated = translator(summary)
        if translated is None:
            # translator removed it â€” keep the original summary as-is (already done)
            pass

    return summary, decisions, action_items


def generate_report(session_id: str) -> ReportView | None:
    """Read the transcript, analyse it, persist and return the report.

    Delegates persistence to :mod:`app.db.repository` so the report route, the
    export and the UI all read exactly the same rows.
    """
    from app.db import repository

    session = repository.get_session(session_id)
    if session is None:
        return None

    pairs = repository.list_pairs(session_id)
    duration_ms = max((pair.end_ms for pair in pairs), default=0)
    summary, decisions, action_items = summarize(
        pairs, title=session.title, duration_ms=duration_ms
    )
    participants = sorted({pair.speaker for pair in pairs if pair.speaker != "unknown"})
    return repository.save_report(
        session_id,
        title=session.title,
        summary=summary,
        decisions=decisions,
        action_items=action_items,
        participants=participants,
        duration_ms=duration_ms,
    )
