"""Domain models shared by the API layer and the adapters.

Field names and semantics mirror `packages/shared/src/types.ts`.
"""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


def utc_now() -> datetime:
    return datetime.now(tz=UTC)


class AdapterKind(StrEnum):
    STT = "stt"
    TRANSLATION = "translation"
    TTS = "tts"
    AUDIO_ROUTER = "audio_router"


class ProviderLocation(StrEnum):
    LOCAL = "local"
    CLOUD = "cloud"
    HYBRID = "hybrid"


class HealthStatus(StrEnum):
    OK = "ok"
    DEGRADED = "degraded"
    DOWN = "down"


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class WireModel(Model):
    """Base for API payloads whose JSON uses camelCase.

    Python code keeps snake_case; FastAPI serializes by alias so the shared
    TypeScript types stay idiomatic.
    """

    model_config = ConfigDict(
        extra="forbid",
        alias_generator=to_camel,
        populate_by_name=True,
    )


class AudioFrame(Model):
    """A block of PCM16 little-endian audio."""

    data: bytes
    sample_rate: int = Field(default=16_000, ge=8_000, le=192_000)
    channels: int = Field(default=1, ge=1, le=8)
    timestamp_ms: int = Field(default=0, ge=0)


class TranscriptionRequest(Model):
    frames: list[AudioFrame] = Field(default_factory=list)
    language: str | None = None
    partial: bool = False
    session_id: str | None = None


class TranscriptSegment(Model):
    id: str
    session_id: str
    speaker: str = "unknown"
    language: str
    text: str
    start_ms: int = Field(ge=0)
    end_ms: int = Field(ge=0)
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    is_final: bool = True
    created_at: datetime = Field(default_factory=utc_now)


class TranslationRequest(Model):
    text: str = Field(min_length=1)
    source_language: str = "auto"
    target_language: str
    context: list[str] = Field(default_factory=list)
    segment_id: str | None = None


class TranslationResult(Model):
    segment_id: str | None = None
    source_language: str
    target_language: str
    source_text: str
    translated_text: str
    latency_ms: float | None = None
    engine: str


class SpeechRequest(Model):
    text: str = Field(min_length=1)
    language: str = "en"
    mode: Literal["local", "cloud-clone"] = "local"
    voice_id: str | None = None
    sample_rate: int = Field(default=22_050, ge=8_000, le=48_000)


class AudioRoute(Model):
    id: str
    source: Literal["microphone", "system", "file"]
    sink: Literal["speaker", "virtual-cable", "buffer"]
    sample_rate: int = Field(default=16_000, ge=8_000, le=48_000)
    channels: int = Field(default=1, ge=1, le=2)
    enabled: bool = True


class AdapterInventory(Model):
    stt: list[str] = Field(default_factory=list)
    translation: list[str] = Field(default_factory=list)
    tts: list[str] = Field(default_factory=list)
    audio_router: list[str] = Field(default_factory=list)


class HealthCheck(Model):
    name: str
    status: HealthStatus
    detail: str | None = None


class HealthResponse(Model):
    status: HealthStatus
    service: str
    version: str
    environment: str
    device: str
    adapters: AdapterInventory
    checks: list[HealthCheck]
    timestamp: datetime = Field(default_factory=utc_now)


class ActionItem(Model):
    id: str
    text: str
    owner: str | None = None
    due_date: str | None = None
    done: bool = False


class MeetingSummary(Model):
    session_id: str
    title: str
    started_at: datetime
    ended_at: datetime | None = None
    participants: list[str] = Field(default_factory=list)
    summary: str = ""
    action_items: list[ActionItem] = Field(default_factory=list)
    decisions: list[str] = Field(default_factory=list)


class ProgressSnapshot(WireModel):
    """Current build progress shown in the In-App Orchestrator dashboard."""

    phase: int = Field(ge=1, le=4)
    percent_complete: int = Field(ge=0, le=100)
    summary: str = ""
    updated_at: datetime = Field(default_factory=utc_now)


class ProgressUpdate(WireModel):
    """Partial update; omitted fields are left unchanged."""

    phase: int | None = Field(default=None, ge=1, le=4)
    percent_complete: int | None = Field(default=None, ge=0, le=100)
    summary: str | None = Field(default=None, max_length=8000)


class ProgressReportEntry(WireModel):
    id: str
    phase: int = Field(ge=1, le=4)
    percent_complete: int = Field(ge=0, le=100)
    body: str
    created_at: datetime


class OrchestratorChatRequest(WireModel):
    message: str = Field(min_length=1, max_length=4000)


class OrchestratorChatResponse(WireModel):
    reply: str
    intent: str
    progress: ProgressSnapshot
    actions: list[str] = Field(default_factory=list)
