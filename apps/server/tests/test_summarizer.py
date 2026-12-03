"""Unit tests for the deterministic bilingual report summarizer.

No network, no model weights, offline only.
"""

from __future__ import annotations

from app.domain.models import TranscriptPair
from app.services.summarizer import generate_report, summarize

# ---------------------------------------------------------------------------
# Helper: build a TranscriptPair from minimal args (WireModel fields)
# ---------------------------------------------------------------------------


def make_pair(
    segment_id: str = "seg1",
    speaker: str = "Alice",
    source_language: str = "en",
    source_text: str = "",
    target_language: str = "en",
    translated_text: str = "",
    start_ms: int = 0,
    end_ms: int = 500,
    is_final: bool = True,
) -> TranscriptPair:
    return TranscriptPair(
        segment_id=segment_id,
        speaker=speaker,
        source_language=source_language,
        source_text=source_text,
        target_language=target_language,
        translated_text=translated_text,
        start_ms=start_ms,
        end_ms=end_ms,
        is_final=is_final,
    )


# ---------------------------------------------------------------------------
# Test: summarize — empty transcript
# ---------------------------------------------------------------------------


def test_summarize_empty():
    summary, decisions, action_items = summarize(
        pairs=[],
        title="Test meeting",
        duration_ms=0,
    )
    assert summary == "No transcript was captured for this session."
    assert decisions == []
    assert action_items == []


# ---------------------------------------------------------------------------
# Test: summarize — summary mentions participants
# ---------------------------------------------------------------------------


def test_summarize_participants():
    pairs = [
        make_pair(speaker="Alice", source_text="We need to finish the project."),
        make_pair(speaker="Bob", source_text="I will handle the testing."),
    ]
    summary, decisions, action_items = summarize(
        pairs=pairs,
        title="Project sync",
        duration_ms=300000,
    )
    # Summary should mention participants
    alice_or_bob = "Alice" in summary or "Bob" in summary
    assert alice_or_bob, f"Summary did not mention participants: {summary!r}"
    # Should be 2-4 sentences
    sentences = [s for s in summary.split(". ") if s.strip()]
    assert 2 <= len(sentences) <= 4, f"Expected 2-4 sentences, got {len(sentences)}: {summary!r}"


# ---------------------------------------------------------------------------
# Test: summarize — duplicate suppression
# ---------------------------------------------------------------------------


def test_summarize_duplicate_suppression():
    text = "We need to finish the project. We need to finish the project. I agree."
    pairs = [
        make_pair(source_text=text),
        make_pair(source_text="I agree."),
    ]
    summary, decisions, action_items = summarize(
        pairs=pairs,
        title="Test",
        duration_ms=0,
    )
    # The duplicate "We need to finish the project." should be suppressed;
    # summary should not contain two copies of the same sentence.
    # Count occurrences of the key phrase
    count = summary.count("We need to finish the project")
    assert count <= 1, f"Duplicate sentence in summary: {summary!r}"


# ---------------------------------------------------------------------------
# Test: summarize — owner/due-date extraction
# ---------------------------------------------------------------------------


def test_summarize_owner_due_date():
    pairs = [
        make_pair(speaker="Alice", source_text="Alice needs to send the report by Friday."),
        make_pair(speaker="Bob", source_text="Bob must prepare the slides."),
        make_pair(speaker="Carol", source_text="Carol will review the draft."),
    ]
    summary, decisions, action_items = summarize(
        pairs=pairs,
        title="Test",
        duration_ms=0,
    )
    # At least one action item should have owner="Alice"
    alice_items = [a for a in action_items if a.get("owner") == "Alice"]
    assert len(alice_items) >= 1, f"Expected Alice as owner, got {action_items}"
    # Alice's item should have due_date="Friday" (or similar date-ish token)
    alice_item = alice_items[0]
    assert alice_item["due_date"] is not None, f"Expected due_date for Alice, got {alice_item}"
    # Due date should contain "Friday" or similar
    assert "Friday" in alice_item["due_date"], f"Due date: {alice_item['due_date']}"


# ---------------------------------------------------------------------------
# Test: summarize — Spanish/Portuguese decision cues
# ---------------------------------------------------------------------------


def test_summarize_spanish_decision_cues():
    pairs = [
        make_pair(
            speaker="Alice",
            source_text="Vamos a reunirnos mañana a las 10",
        ),
        make_pair(
            speaker="Bob",
            source_text="Decision approved",
        ),
    ]
    summary, decisions, action_items = summarize(
        pairs=pairs,
        title="Test",
        duration_ms=0,
    )
    # "Vamos" is a decision cue; "approved" is a decision cue
    assert len(decisions) >= 1, f"Expected at least 1 decision, got {decisions}"
    # "aprovado" (Portuguese) should also trigger if present; "decided" too


# ---------------------------------------------------------------------------
# Test: summarize — Spanish/Portuguese obligation cues
# ---------------------------------------------------------------------------


def test_summarize_portuguese_obligation_cues():
    pairs = [
        make_pair(
            speaker="Alice",
            source_text="Alice precisa enviar o documento",
        ),
        make_pair(
            speaker="Bob",
            source_text="must review",
        ),
    ]
    summary, decisions, action_items = summarize(
        pairs=pairs,
        title="Test",
        duration_ms=0,
    )
    # "precisa" is a Portuguese obligation cue; "must" is English
    assert len(action_items) >= 1, f"Expected at least 1 action item, got {action_items}"
    # Alice's item should have owner="Alice"
    alice_items = [a for a in action_items if a.get("owner") == "Alice"]
    assert len(alice_items) >= 1, f"Expected Alice as action owner, got {action_items}"


# ---------------------------------------------------------------------------
# Test: generate_report — DB-backed roundtrip
# ---------------------------------------------------------------------------


def test_generate_report_db_roundtrip():
    """DB-backed generate_report: create session, add segments, generate, re-read."""
    from app.db import repository
    from app.db.session import init_db
    from app.domain.models import TranslationResult

    init_db()

    session = repository.create_session("Demo meeting", "en", "en")
    repository.add_segment(
        session.id,
        "We need to finalize the budget by Friday.",
        "en",
        0,
        5_000,
        speaker="Alice",
        translation=TranslationResult(
            source_language="en",
            target_language="pt-BR",
            source_text="We need to finalize the budget by Friday.",
            translated_text="Precisamos finalizar o orçamento até sexta.",
            engine="local-mt",
        ),
    )
    repository.add_segment(
        session.id,
        "Bob must prepare the slides and send them over.",
        "en",
        5_000,
        10_000,
        speaker="Bob",
    )

    report = generate_report(session_id=session.id)
    assert report is not None, "generate_report returned None"
    assert report.summary != "", "Summary should not be empty"
    assert isinstance(report.decisions, list)
    assert report.action_items, "Expected at least one action item"

    saved = repository.get_report(session.id)
    assert saved is not None, "Saved report not found"
    assert saved.summary == report.summary
    assert saved.decisions == report.decisions
    assert [item.text for item in saved.action_items] == [item.text for item in report.action_items]


# ---------------------------------------------------------------------------
# Edge: translator callback
# ---------------------------------------------------------------------------


def test_summarize_translator():
    def my_translator(text: str) -> str | None:
        if "budget" in text.lower():
            return "Tradução: precisamos finalizar o orçamento."
        return None

    pairs = [
        make_pair(speaker="Alice", source_text="We need to finalize the budget."),
    ]
    summary, decisions, action_items = summarize(
        pairs=pairs,
        title="Test",
        duration_ms=0,
        translator=my_translator,
    )
    # Translator returned a translation for "budget" — summary should have it appended
    assert "Tradução" in summary, f"Expected translation in summary: {summary!r}"
    # Should still contain the original content
    assert "Alice" in summary, f"Expected Alice in summary: {summary!r}"


def test_summarize_translator_none():
    def none_translator(text: str) -> str | None:
        return None

    pairs = [
        make_pair(speaker="Alice", source_text="We need to finalize the budget."),
    ]
    summary, decisions, action_items = summarize(
        pairs=pairs,
        title="Test",
        duration_ms=0,
        translator=none_translator,
    )
    # Translator returned None — keep original only
    assert "Tradução" not in summary, "Should not have translation when translator returns None"
    assert "We need to finalize the budget" in summary
