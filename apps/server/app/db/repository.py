"""SQLite repository for sessions, bilingual transcripts and reports."""

from __future__ import annotations

import uuid as _uuid_mod

from sqlalchemy import (
    delete,
    func,
    select,
)

from app.db.models import (
    ActionItemRow,
    MeetingReportRow,
    MeetingSession,
    TranscriptSegmentRow,
    TranslationRow,
)
from app.db.session import session_scope
from app.domain.models import ActionItemView, ReportView, SessionView, TranscriptPair, utc_now


def create_session(title: str, source_language: str, target_language: str) -> SessionView:
    """Create a new meeting session."""
    session_id = str(_uuid_mod.uuid4())
    now = utc_now()

    with session_scope() as db:
        db.execute(
            MeetingSession.__table__.insert().values(
                id=session_id,
                title=title,
                source_language=source_language,
                target_language=target_language,
                status="recording",
                participants=[],
                started_at=now,
            )
        )

    return SessionView(
        id=session_id,
        title=title,
        status="recording",
        source_language=source_language,
        target_language=target_language,
        started_at=now,
        ended_at=None,
        segment_count=0,
    )


def get_session(session_id: str) -> SessionView | None:
    """Get a session by ID."""
    with session_scope() as db:
        result = db.execute(
            select(MeetingSession).where(MeetingSession.id == session_id)
        ).scalar_one_or_none()

        if result is None:
            return None

        segment_count = (
            db.execute(
                select(func.count(TranscriptSegmentRow.id)).where(
                    TranscriptSegmentRow.session_id == session_id
                )
            ).scalar()
            or 0
        )

    return SessionView(
        id=result.id,
        title=result.title,
        status=result.status,
        source_language=result.source_language,
        target_language=result.target_language,
        started_at=result.started_at,
        ended_at=result.ended_at,
        segment_count=segment_count,
    )


def list_sessions(limit: int = 50) -> list[SessionView]:
    """List sessions newest first, limit clamped 1..200."""
    limit = max(1, min(limit, 200))

    with session_scope() as db:
        sessions = (
            db.execute(
                select(MeetingSession)
                .order_by(MeetingSession.started_at.desc())
                .limit(limit)
                .offset(0)
            )
            .scalars()
            .all()
        )

        segment_counts: dict[str, int] = {}
        for s in sessions:
            count = (
                db.execute(
                    select(func.count(TranscriptSegmentRow.id)).where(
                        TranscriptSegmentRow.session_id == s.id
                    )
                ).scalar()
                or 0
            )
            segment_counts[s.id] = count

        results: list[SessionView] = []
        for s in sessions:
            results.append(
                SessionView(
                    id=s.id,
                    title=s.title,
                    status=s.status,
                    source_language=s.source_language,
                    target_language=s.target_language,
                    started_at=s.started_at,
                    ended_at=s.ended_at,
                    segment_count=segment_counts[s.id],
                )
            )

    return results


def end_session(session_id: str) -> SessionView | None:
    """Mark a session as completed with ended_at now. Idempotent."""
    now = utc_now()

    with session_scope() as db:
        result = db.execute(
            select(MeetingSession).where(MeetingSession.id == session_id)
        ).scalar_one_or_none()

        if result is None:
            return None

        result.status = "completed"
        result.ended_at = now

    return SessionView(
        id=result.id,
        title=result.title,
        status=result.status,
        source_language=result.source_language,
        target_language=result.target_language,
        started_at=result.started_at,
        ended_at=result.ended_at,
        segment_count=0,
    )


def delete_session(session_id: str) -> bool:
    """Delete children explicitly, then session. Returns bool."""
    with session_scope() as db:
        # Delete children in reverse dependency order
        db.execute(
            delete(ActionItemRow).where(
                ActionItemRow.report_id.in_(
                    select(MeetingReportRow.id).where(MeetingReportRow.session_id == session_id)
                )
            )
        )
        db.execute(delete(MeetingReportRow).where(MeetingReportRow.session_id == session_id))
        db.execute(
            delete(TranslationRow).where(
                TranslationRow.segment_id.in_(
                    select(TranscriptSegmentRow.id).where(
                        TranscriptSegmentRow.session_id == session_id
                    )
                )
            )
        )
        db.execute(
            delete(TranscriptSegmentRow).where(TranscriptSegmentRow.session_id == session_id)
        )
        db.execute(delete(MeetingSession).where(MeetingSession.id == session_id))

    return True


def add_segment(
    session_id: str,
    text: str,
    language: str,
    start_ms: int,
    end_ms: int,
    speaker: str = "unknown",
    confidence: float | None = None,
    translation: object | None = None,
) -> TranscriptPair | None:
    """Store a transcript segment; if translation is not None also store a TranslationRow.

    Returns None when the session is missing.
    Returned pair uses translation text when present, else "".
    Appends a non-"unknown" speaker to meeting_sessions.participants (unique, cap 20).
    """
    with session_scope() as db:
        # Check session exists
        session = db.execute(
            select(MeetingSession).where(MeetingSession.id == session_id)
        ).scalar_one_or_none()

        if session is None:
            return None

        # Append non-"unknown" speaker to participants (unique, cap 20)
        if speaker != "unknown" and speaker not in session.participants:
            if len(session.participants) < 20:
                session.participants.append(speaker)
        # Persist participants change explicitly via UPDATE
        db.execute(
            MeetingSession.__table__.update()
            .where(MeetingSession.id == session_id)
            .values(participants=session.participants)
        )

        # Store the transcript segment
        segment_id = str(_uuid_mod.uuid4())
        db.execute(
            TranscriptSegmentRow.__table__.insert().values(
                id=segment_id,
                session_id=session_id,
                speaker=speaker,
                language=language,
                text=text,
                start_ms=start_ms,
                end_ms=end_ms,
                confidence=confidence,
                is_final=True,
            )
        )

        # Determine translation text and target language
        translated_text: str = ""
        target_lang: str = session.target_language

        if translation is not None:
            # Store the translation row
            trans_id = str(_uuid_mod.uuid4())
            t_target_language = getattr(translation, "target_language", session.target_language)
            t_translated_text = getattr(translation, "translated_text", "")
            t_engine = getattr(translation, "engine", "local-mt")
            t_latency = getattr(translation, "latency_ms", None)

            db.execute(
                TranslationRow.__table__.insert().values(
                    id=trans_id,
                    segment_id=segment_id,
                    target_language=t_target_language,
                    text=t_translated_text,
                    engine=t_engine,
                    latency_ms=t_latency,
                )
            )
            translated_text = t_translated_text
            target_lang = t_target_language

        return TranscriptPair(
            segment_id=segment_id,
            speaker=speaker,
            source_language=language,
            source_text=text,
            target_language=target_lang,
            translated_text=translated_text,
            start_ms=start_ms,
            end_ms=end_ms,
            is_final=True,
        )


def list_pairs(
    session_id: str,
    target_language: str | None = None,
) -> list[TranscriptPair]:
    """Ordered by start_ms; pick the row matching target_language, else the newest
    translation for that segment."""
    with session_scope() as db:
        # Get the session's target language as fallback
        session_result = db.execute(
            select(MeetingSession).where(MeetingSession.id == session_id)
        ).scalar_one_or_none()
        if session_result is None:
            return []

        fallback_target = session_result.target_language

        # Query all segments for this session, ordered by start_ms
        segments = (
            db.execute(
                select(TranscriptSegmentRow)
                .where(TranscriptSegmentRow.session_id == session_id)
                .order_by(TranscriptSegmentRow.start_ms)
            )
            .scalars()
            .all()
        )

        pairs: list[TranscriptPair] = []

        for seg in segments:
            # Find translation: match target_language if specified, else newest
            q = select(TranslationRow).where(TranslationRow.segment_id == seg.id)

            if target_language is not None:
                q = q.where(TranslationRow.target_language == target_language)

            q = q.order_by(TranslationRow.created_at.desc()).limit(1)
            trans_result = db.execute(q).scalar_one_or_none()

            if trans_result is not None:
                translated_text = trans_result.text
                tl = trans_result.target_language
            else:
                translated_text = ""
                tl = fallback_target

            pairs.append(
                TranscriptPair(
                    segment_id=seg.id,
                    speaker=seg.speaker,
                    source_language=seg.language,
                    source_text=seg.text,
                    target_language=tl,
                    translated_text=translated_text,
                    start_ms=seg.start_ms,
                    end_ms=seg.end_ms,
                    is_final=seg.is_final,
                )
            )

    return pairs


def save_report(
    session_id: str,
    title: str,
    summary: str,
    decisions: list[str],
    action_items: list[dict],
    participants: list[str],
    duration_ms: int,
) -> ReportView | None:
    """Upsert by session_id (one report per session; delete old action items first).

    Dict keys: text, owner, due_date, done.
    Returns None if the session is missing.
    """
    with session_scope() as db:
        # Check session exists
        session = db.execute(
            select(MeetingSession).where(MeetingSession.id == session_id)
        ).scalar_one_or_none()

        if session is None:
            return None

        # Delete existing report and its action items (upsert by session_id)
        db.execute(
            delete(ActionItemRow).where(
                ActionItemRow.report_id.in_(
                    select(MeetingReportRow.id).where(MeetingReportRow.session_id == session_id)
                )
            )
        )
        db.execute(delete(MeetingReportRow).where(MeetingReportRow.session_id == session_id))

        # Create new report
        report_id = str(_uuid_mod.uuid4())
        db.execute(
            MeetingReportRow.__table__.insert().values(
                id=report_id,
                session_id=session_id,
                title=title,
                summary=summary,
                decisions=decisions,
                participants=participants,
                duration_ms=duration_ms,
            )
        )

        # Create action items
        for ai in action_items:
            ai_id = str(_uuid_mod.uuid4())
            db.execute(
                ActionItemRow.__table__.insert().values(
                    id=ai_id,
                    report_id=report_id,
                    text=ai.get("text", ""),
                    owner=ai.get("owner"),
                    due_date=ai.get("due_date"),
                    done=ai.get("done", False),
                )
            )

        # Read back the report with its action items
        report = db.execute(
            select(MeetingReportRow).where(MeetingReportRow.session_id == session_id)
        ).scalar_one()

        # Get action items for this report
        action_items_rows = (
            db.execute(select(ActionItemRow).where(ActionItemRow.report_id == report.id))
            .scalars()
            .all()
        )

        action_item_views = [
            ActionItemView(
                id=ai.id,
                text=ai.text,
                owner=ai.owner,
                due_date=ai.due_date,
                done=ai.done,
            )
            for ai in action_items_rows
        ]

        return ReportView(
            id=report.id,
            session_id=report.session_id,
            title=report.title,
            generated_at=report.generated_at,
            summary=report.summary,
            decisions=report.decisions,
            action_items=action_item_views,
            participants=report.participants,
            duration_ms=report.duration_ms,
        )


def get_report(session_id: str) -> ReportView | None:
    """Get report by session_id. Returns None if the session is missing."""
    with session_scope() as db:
        result = db.execute(
            select(MeetingReportRow).where(MeetingReportRow.session_id == session_id)
        ).scalar_one_or_none()

        if result is None:
            return None

        action_items_rows = (
            db.execute(select(ActionItemRow).where(ActionItemRow.report_id == result.id))
            .scalars()
            .all()
        )

        action_item_views = [
            ActionItemView(
                id=ai.id,
                text=ai.text,
                owner=ai.owner,
                due_date=ai.due_date,
                done=ai.done,
            )
            for ai in action_items_rows
        ]

        return ReportView(
            id=result.id,
            session_id=result.session_id,
            title=result.title,
            generated_at=result.generated_at,
            summary=result.summary,
            decisions=result.decisions,
            action_items=action_item_views,
            participants=result.participants,
            duration_ms=result.duration_ms,
        )


def export_markdown(session_id: str) -> tuple[str, str] | None:
    """Generate (filename, markdown) for a session.

    Returns None if session missing.
    Markdown includes: title/time/participants, bilingual table (source | translation),
    decisions, action items.
    """
    with session_scope() as db:
        # Check session exists
        session = db.execute(
            select(MeetingSession).where(MeetingSession.id == session_id)
        ).scalar_one_or_none()

        if session is None:
            return None

        # Get report if exists
        report_result = db.execute(
            select(MeetingReportRow).where(MeetingReportRow.session_id == session_id)
        ).scalar_one_or_none()

        # Get segments with translations
        segments = db.execute(
            select(TranscriptSegmentRow, TranslationRow)
            .outerjoin(TranslationRow, TranslationRow.segment_id == TranscriptSegmentRow.id)
            .where(TranscriptSegmentRow.session_id == session_id)
            .order_by(TranscriptSegmentRow.start_ms)
        ).fetchall()

        # Build bilingual table rows
        bilingual_rows: list[str] = []
        for seg_row, trans_row in segments:
            source_text = seg_row.text
            if trans_row is not None:
                translated_text = trans_row.text
            else:
                translated_text = ""

            bilingual_rows.append(f"| {source_text} | {translated_text} |")

        # Build decisions list
        "\n".join(f"- {d}" for d in (report_result.decisions if report_result else []))

        # Build action items list
        action_items_md: list[str] = []
        if report_result:
            ai_rows = (
                db.execute(select(ActionItemRow).where(ActionItemRow.report_id == report_result.id))
                .scalars()
                .all()
            )
            action_items_md = [
                f"- **{ai.text}** (owner: {ai.owner}, due: {ai.due_date}, done: {ai.done})"
                for ai in ai_rows
            ]

        # Generate filename
        filename = f"{session_id}.md"

        # Build markdown content
        lines: list[str] = []

        # Header: title / time / participants
        ended_str = (
            f" - {session.ended_at.strftime('%Y-%m-%d %H:%M:%S')}" if session.ended_at else ""
        )
        lines.append(f"# {session.title}{ended_str}")
        lines.append(f"**Participants:** {', '.join(session.participants)}")
        lines.append("")

        # Bilingual table
        lines.append("## Bilingual Transcript")
        lines.append("| Source | Translation |")
        lines.append("|--------|-------------|")
        for brow in bilingual_rows:
            lines.append(brow)
        lines.append("")

        # Decisions
        lines.append("## Decisions")
        if report_result and report_result.decisions:
            lines.extend(f"- {d}" for d in report_result.decisions)
        else:
            lines.append("_No decisions recorded._")
        lines.append("")

        # Action items
        lines.append("## Action Items")
        if action_items_md:
            lines.extend(action_items_md)
        else:
            lines.append("_No action items recorded._")
        lines.append("")

        # Summary
        if report_result and report_result.summary:
            lines.append(f"> **Summary:** {report_result.summary}")

        markdown = "\n".join(lines)

        return filename, markdown
