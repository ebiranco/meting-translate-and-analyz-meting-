"""ORM models.

Persistence is intentionally small and local: SQLite, no audio blobs, no secrets.
The In-App Orchestrator reads and writes :class:`Progress` to report where the
build stands; :class:`ProgressReport` keeps a short audit trail of updates.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import CheckConstraint, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


def _utc_now() -> datetime:
    return datetime.now(tz=UTC)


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

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid4())
    )
    phase: Mapped[int] = mapped_column(Integer, nullable=False)
    percent_complete: Mapped[int] = mapped_column(Integer, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utc_now
    )


class SettingOverride(Base):
    """Persisted runtime preferences the orchestrator may change.

    Values are plain strings (for example ``tts_voice=en_US-amy-medium``).
    Adapters read them when they load, so a change applies to the next session
    without mutating process-wide settings.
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


__all__ = ["Base", "Progress", "ProgressReport", "SettingOverride"]
