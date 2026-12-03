"""ORM models.

Persistence is local-only: SQLite, no audio blobs, no secrets. The In-App
Orchestrator owns ``progress`` / ``progress_reports`` / ``setting_overrides``;
meeting capture adds ``meeting_sessions``, ``transcript_segments``,
``translations``, ``meeting_reports`` and ``action_items``.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def _utc_now() -> datetime:
    return datetime.now(tz=UTC)


def _uuid() -> str:
    return str(uuid4())


class Progress(Base):
    """Singleton row describing the current build phase.

    There is exactly one row, with ``id = 1``. Phase is bounded to 1..4 and the
    percentage to 0..100 so a bad orchestrator reply cannot corrupt the report.
    """

    __tablename__ = "progress"
    __table_args__ = (
        CheckConstraint("phase >= 1 AND phase <= 4", name="ck_progress_phase"),
        CheckConstraint(
            "percent_complete >= 0 AND percent_complete <= 100",
            name="ck_progress_percent",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    phase: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    percent_complete: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utc_now,
        onupdate=_utc_now,
    )


class ProgressReport(Base):
    """Append-only history of progress reports written by the orchestrator."""

    __tablename__ = "progress_reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    phase: Mapped[int] = mapped_column(Integer, nullable=False)
    percent_complete: Mapped[int] = mapped_column(Integer, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utc_now
    )


class SettingOverride(Base):
    """Persisted runtime preferences the orchestrator may change.

    Values are plain strings (for example ``tts_voice=en_US-amy-medium``).
    Adapters read them when they load and the runtime applies them immediately
    when the orchestrator writes a new value.
    """

    __tablename__ = "setting_overrides"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=_utc_now,
        onupdate=_utc_now,
    )


class MeetingSession(Base):
    """A recording session: one meeting, from start to end."""

    __tablename__ = "meeting_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="Untitled meeting")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="recording")
    source_language: Mapped[str] = mapped_column(String(16), nullable=False, default="auto")
    target_language: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    participants: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utc_now
    )
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class TranscriptSegmentRow(Base):
    """One final (or, briefly, partial) utterance stored on disk."""

    __tablename__ = "transcript_segments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("meeting_sessions.id", ondelete="CASCADE"), index=True
    )
    speaker: Mapped[str] = mapped_column(String(64), nullable=False, default="unknown")
    language: Mapped[str] = mapped_column(String(16), nullable=False, default="auto")
    text: Mapped[str] = mapped_column(Text, nullable=False)
    start_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    end_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_final: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utc_now
    )


class TranslationRow(Base):
    """The translation of one transcript segment, per target language."""

    __tablename__ = "translations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    segment_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("transcript_segments.id", ondelete="CASCADE"), index=True
    )
    target_language: Mapped[str] = mapped_column(String(16), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    engine: Mapped[str] = mapped_column(String(64), nullable=False, default="local-mt")
    latency_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utc_now
    )


class MeetingReportRow(Base):
    """The summarizer's output for one session."""

    __tablename__ = "meeting_reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("meeting_sessions.id", ondelete="CASCADE"),
        unique=True,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    decisions: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    participants: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    generated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utc_now
    )


class ActionItemRow(Base):
    """An action item attached to a meeting report."""

    __tablename__ = "action_items"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    report_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("meeting_reports.id", ondelete="CASCADE"), index=True
    )
    text: Mapped[str] = mapped_column(Text, nullable=False)
    owner: Mapped[str | None] = mapped_column(String(64), nullable=True)
    due_date: Mapped[str | None] = mapped_column(String(32), nullable=True)
    done: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


__all__ = [
    "ActionItemRow",
    "Base",
    "MeetingReportRow",
    "MeetingSession",
    "Progress",
    "ProgressReport",
    "SettingOverride",
    "TranscriptSegmentRow",
    "TranslationRow",
]
