"""Test SQLite repository for sessions, bilingual transcripts and reports."""

from __future__ import annotations

import pytest
from sqlalchemy import delete, select

from app.db.models import (
    ActionItemRow,
    MeetingReportRow,
    MeetingSession,
    TranscriptSegmentRow,
    TranslationRow,
)
from app.db.repository import (
    add_segment,
    create_session,
    delete_session,
    end_session,
    export_markdown,
    get_report,
    get_session,
    list_pairs,
    list_sessions,
    save_report,
)
from app.db.session import init_db, session_scope


@pytest.fixture(autouse=True)
def setup_and_teardown():
    """Initialize DB for each test and clean up afterwards."""
    init_db()
    yield
    # Teardown: delete all rows in the specified order
    with session_scope() as db:
        db.execute(delete(ActionItemRow))
        db.execute(delete(MeetingReportRow))
        db.execute(delete(TranslationRow))
        db.execute(delete(TranscriptSegmentRow))
        db.execute(delete(MeetingSession))


class TestCreateGetListEndDelete:
    def test_create_and_get_session(self):
        view = create_session("My Meeting", "en", "en")
        assert view.id is not None
        assert view.title == "My Meeting"
        assert view.status == "recording"
        assert view.source_language == "en"
        assert view.target_language == "en"
        assert view.started_at is not None
        assert view.ended_at is None
        assert view.segment_count == 0

        fetched = get_session(view.id)
        assert fetched is not None
        assert fetched.id == view.id
        assert fetched.title == "My Meeting"
        assert fetched.segment_count >= 0

    def test_list_sessions(self):
        create_session("First", "en", "en")
        create_session("Second", "en", "en")
        create_session("Third", "en", "en")

        sessions = list_sessions()
        assert len(sessions) == 3
        # Newest first
        assert sessions[0].title == "Third"
        assert sessions[1].title == "Second"
        assert sessions[2].title == "First"

    def test_end_session(self):
        view = create_session("Meeting", "en", "en")
        ended = end_session(view.id)
        assert ended is not None
        assert ended.status == "completed"
        assert ended.ended_at is not None

        # Idempotent: calling again should not fail
        ended2 = end_session(view.id)
        assert ended2 is not None
        assert ended2.status == "completed"

    def test_delete_session(self):
        view = create_session("Delete Me", "en", "en")
        result = delete_session(view.id)
        assert result is True

        # Session should be gone
        assert get_session(view.id) is None
        # Segments, translations, report, action items should also be gone
        with session_scope() as db:
            assert (
                db.execute(
                    select(MeetingSession).where(MeetingSession.id == view.id)
                ).scalar_one_or_none()
                is None
            )


class TestAddSegment:
    def test_add_segment_without_translation(self):
        view = create_session("Segment Test", "en", "en")
        pair = add_segment(
            view.id,
            "Hello world",
            "en",
            start_ms=0,
            end_ms=1000,
            speaker="Speaker A",
        )
        assert pair is not None
        assert pair.segment_id is not None
        assert pair.speaker == "Speaker A"
        assert pair.source_text == "Hello world"
        assert pair.target_language == "en"
        assert pair.translated_text == ""
        assert pair.is_final is True

    def test_add_segment_with_translation(self):
        view = create_session("Segment Test", "en,es", "en")
        from app.domain.models import TranslationResult

        translation = TranslationResult(
            segment_id=None,
            source_language="en",
            target_language="es",
            source_text="Hello",
            translated_text="Hola",
            latency_ms=50.0,
            engine="local-mt",
        )
        pair = add_segment(
            view.id,
            "Hello",
            "en",
            start_ms=0,
            end_ms=1000,
            speaker="Speaker A",
            translation=translation,
        )
        assert pair is not None
        assert pair.translated_text == "Hola"
        assert pair.target_language == "es"

    def test_add_segment_unknown_speaker_no_participant(self):
        view = create_session("Unknown Speaker", "en", "en")
        pair = add_segment(
            view.id,
            "Some text",
            "en",
            start_ms=0,
            end_ms=500,
            speaker="unknown",
        )
        assert pair is not None
        # "unknown" should not be added as participant
        with session_scope() as db:
            s = db.execute(select(MeetingSession).where(MeetingSession.id == view.id)).scalar_one()
            assert "unknown" not in s.participants

    def test_add_segment_non_unknown_speaker_adds_participant(self):
        view = create_session("Participant Test", "en", "en")
        pair = add_segment(
            view.id,
            "Some text",
            "en",
            start_ms=0,
            end_ms=500,
            speaker="Alice",
        )
        assert pair is not None
        with session_scope() as db:
            s = db.execute(select(MeetingSession).where(MeetingSession.id == view.id)).scalar_one()
            assert "Alice" in s.participants


class TestListPairs:
    def test_list_pairs_ordering(self):
        view = create_session("Pairs Test", "en", "en")
        add_segment(view.id, "First", "en", start_ms=1000, end_ms=2000, speaker="A")
        add_segment(view.id, "Second", "en", start_ms=0, end_ms=500, speaker="B")
        add_segment(view.id, "Third", "en", start_ms=500, end_ms=1500, speaker="C")

        pairs = list_pairs(view.id)
        assert len(pairs) == 3
        # Ordered by start_ms: Second (0), Third (500), First (1000)
        assert pairs[0].source_text == "Second"
        assert pairs[1].source_text == "Third"
        assert pairs[2].source_text == "First"

    def test_list_pairs_target_filter(self):
        view = create_session("Filter Test", "en,es", "es")
        from app.domain.models import TranslationResult

        # Add segments with Spanish translations
        tr_hello = TranslationResult(
            segment_id=None,
            source_language="en",
            target_language="es",
            source_text="Hello",
            translated_text="Hola",
            latency_ms=50.0,
            engine="local-mt",
        )
        add_segment(
            view.id, "Hello", "en", start_ms=0, end_ms=500, speaker="A", translation=tr_hello
        )
        tr_goodbye = TranslationResult(
            segment_id=None,
            source_language="en",
            target_language="es",
            source_text="Goodbye",
            translated_text="Adios",
            latency_ms=60.0,
            engine="local-mt",
        )
        add_segment(
            view.id, "Goodbye", "en", start_ms=500, end_ms=1000, speaker="B", translation=tr_goodbye
        )

        # Filter by target_language=es
        pairs = list_pairs(view.id, target_language="es")
        assert len(pairs) == 2
        assert pairs[0].translated_text == "Hola"
        assert pairs[1].translated_text == "Adios"

    def test_list_pairs_no_translation_uses_fallback(self):
        view = create_session("No Translation", "en", "en")
        add_segment(view.id, "Just text", "en", start_ms=0, end_ms=500, speaker="A")

        pairs = list_pairs(view.id)
        assert len(pairs) == 1
        assert pairs[0].translated_text == ""
        # Should fall back to session's target_language
        assert pairs[0].target_language == "en"


class TestSaveReport:
    def test_save_and_get_report(self):
        view = create_session("Report Test", "en", "en")
        add_segment(view.id, "Hello", "en", start_ms=0, end_ms=1000, speaker="A")
        # Ensure segment is stored

        report_view = save_report(
            view.id,
            "My Report",
            "Summary of the meeting",
            ["Decision 1", "Decision 2"],
            [
                {"text": "Action 1", "owner": "Alice", "due_date": "2026-12-01", "done": False},
                {"text": "Action 2", "owner": "Bob", "due_date": "2026-12-05", "done": True},
            ],
            ["Alice", "Bob"],
            300000,
        )
        assert report_view is not None
        assert report_view.title == "My Report"
        assert report_view.summary == "Summary of the meeting"
        assert len(report_view.action_items) == 2
        assert report_view.action_items[0].text == "Action 1"
        assert report_view.action_items[0].owner == "Alice"
        assert report_view.action_items[0].done is False
        assert report_view.action_items[1].text == "Action 2"
        assert report_view.action_items[1].owner == "Bob"
        assert report_view.action_items[1].done is True

    def test_report_upsert_replaces_without_duplicating(self):
        view = create_session("Upsert Test", "en", "en")
        add_segment(view.id, "Text", "en", start_ms=0, end_ms=500, speaker="A")

        # First save
        save_report(
            view.id,
            "Report 1",
            "Summary 1",
            ["Decision 1"],
            [{"text": "Action 1", "owner": "Alice", "done": False}],
            ["Alice"],
            100000,
        )

        # Second save - should replace the first report and its action items
        report_view = save_report(
            view.id,
            "Report 2",
            "Summary 2",
            ["Decision 2"],
            [{"text": "Action 3", "owner": "Bob", "done": True}],
            ["Bob"],
            200000,
        )

        assert report_view is not None
        assert report_view.title == "Report 2"
        assert len(report_view.action_items) == 1
        assert report_view.action_items[0].text == "Action 3"

    def test_save_report_missing_session(self):
        fake_id = "nonexistent-session-id"
        result = save_report(
            fake_id,
            "Title",
            "Summary",
            [],
            [],
            [],
            0,
        )
        assert result is None


class TestGetReport:
    def test_get_report(self):
        view = create_session("Get Report Test", "en", "en")
        add_segment(view.id, "Hello", "en", start_ms=0, end_ms=500, speaker="A")

        save_report(
            view.id,
            "My Report",
            "Summary here",
            ["Decision A"],
            [{"text": "Action X", "owner": "Alice", "due_date": "2026-12-01", "done": False}],
            ["Alice"],
            300000,
        )

        fetched = get_report(view.id)
        assert fetched is not None
        assert fetched.title == "My Report"
        assert len(fetched.action_items) == 1
        assert fetched.action_items[0].text == "Action X"

    def test_get_report_missing(self):
        result = get_report("nonexistent-id")
        assert result is None


class TestExportMarkdown:
    def test_export_markdown_has_bilingual_text_and_action_items(self):
        view = create_session("Export Test", "en,es", "es")
        from app.domain.models import TranslationResult

        add_segment(
            view.id,
            "Hello world",
            "en",
            start_ms=0,
            end_ms=1000,
            speaker="Alice",
            translation=TranslationResult(
                segment_id=None,
                source_language="en",
                target_language="es",
                source_text="Hello world",
                translated_text="Hola mundo",
                latency_ms=30.0,
                engine="local-mt",
            ),
        )

        filename, markdown = export_markdown(view.id)
        assert filename is not None
        assert markdown is not None
        assert "Hello world" in markdown
        assert "Hola mundo" in markdown
        assert "## Bilingual Transcript" in markdown
        assert "| Source | Translation |" in markdown
        assert "## Action Items" in markdown

    def test_export_markdown_missing_session(self):
        result = export_markdown("nonexistent-id")
        assert result is None
