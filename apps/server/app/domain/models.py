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


class SessionStatus(StrEnum):
    RECORDING = "recording"
    COMPLETED = "completed"


class DeviceKind(StrEnum):
    INPUT = "input"
    OUTPUT = "output"
    LOOPBACK = "loopback"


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


# --- Audio devices ---------------------------------------------------------


class DeviceInfo(WireModel):
    """A capture or playback endpoint exposed to the device picker."""

    id: str
    name: str
    kind: DeviceKind
    channels: int = Field(default=1, ge=1, le=64)
    sample_rate: int = Field(default=16_000, ge=8_000, le=192_000)
    is_default: bool = False
    is_loopback: bool = False


class AudioDevicesResponse(WireModel):
    inputs: list[DeviceInfo] = Field(default_factory=list)
    outputs: list[DeviceInfo] = Field(default_factory=list)
    loopback: list[DeviceInfo] = Field(default_factory=list)
    available: bool = False
    detail: str | None = None


class VoiceMeeterDevice(WireModel):
    """One virtual endpoint belonging to VoiceMeeter or VB-Audio."""

    name: str
    kind: DeviceKind
    sample_rate: int
    is_loopback: bool = False


class VoiceMeeterStatus(WireModel):
    """Result of scanning WASAPI and the browser for VoiceMeeter endpoints.

    ``hands_free_disabled`` cannot be detected from an audio endpoint; it stays
    ``None`` and the UI points at :file:`docs/audio-setup.md`.
    """

    detected: bool = False
    driver: str | None = None
    devices: list[VoiceMeeterDevice] = Field(default_factory=list)
    sample_rate: int | None = None
    sample_rate_locked: bool = False
    target_sample_rate: int = 48_000
    hands_free_disabled: bool | None = None
    hands_free_devices: list[str] = Field(default_factory=list)
    detail: str | None = None


# --- Diagnostics -----------------------------------------------------------


class DiagnosticsStatus(WireModel):
    """Component availability for the standalone diagnostics panel."""

    stt_available: bool = False
    stt_adapter: str | None = None
    stt_loaded: bool = False
    tts_available: bool = False
    tts_adapter: str | None = None
    tts_loaded: bool = False
    audio_available: bool = False
    detail: str | None = None


class SttTestResponse(WireModel):
    """Transcript produced by an isolated STT test recording."""

    text: str = ""
    language: str = "auto"
    adapter: str = ""
    duration_ms: int = 0
    latency_ms: float = 0.0
    segment_count: int = 0
    detail: str | None = None


# --- Live transcript -------------------------------------------------------


class TranscriptSegmentView(WireModel):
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


class TranscriptPair(WireModel):
    """One transcript line with its translation, for the bilingual report."""

    segment_id: str
    speaker: str
    source_language: str
    source_text: str
    target_language: str
    translated_text: str
    start_ms: int = Field(ge=0)
    end_ms: int = Field(ge=0)
    is_final: bool = True


class TranslationPayload(WireModel):
    target_language: str
    text: str
    engine: str
    latency_ms: float | None = None


class StreamEvent(WireModel):
    """Server -> client WebSocket message.

    ``partial`` events replace the line with the same ``segment_id``; ``final``
    events are append-only and include the translation when a target language
    was requested. ``error`` carries a human-readable ``message``.
    """

    type: Literal["partial", "final", "error", "ready"]
    segment_id: str | None = None
    text: str | None = None
    language: str | None = None
    start_ms: int | None = None
    end_ms: int | None = None
    confidence: float | None = None
    level: float | None = None
    translation: TranslationPayload | None = None
    message: str | None = None


# --- Sessions & reports ----------------------------------------------------


class SessionCreate(WireModel):
    title: str = Field(default="Untitled meeting", max_length=200)
    source_language: str = "auto"
    target_language: str = "en"


class SessionView(WireModel):
    id: str
    title: str
    status: SessionStatus
    source_language: str
    target_language: str
    started_at: datetime
    ended_at: datetime | None = None
    segment_count: int = 0


class SegmentCreate(WireModel):
    """Append a final transcript line (used when the WS is not in use)."""

    speaker: str = "unknown"
    language: str = "auto"
    text: str = Field(min_length=1)
    start_ms: int = Field(default=0, ge=0)
    end_ms: int = Field(default=0, ge=0)
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)


class ActionItemView(WireModel):
    id: str
    text: str
    owner: str | None = None
    due_date: str | None = None
    done: bool = False


class ReportView(WireModel):
    id: str
    session_id: str
    title: str
    generated_at: datetime
    summary: str
    decisions: list[str] = Field(default_factory=list)
    action_items: list[ActionItemView] = Field(default_factory=list)
    participants: list[str] = Field(default_factory=list)
    duration_ms: int = 0


class SessionDetail(WireModel):
    session: SessionView
    pairs: list[TranscriptPair] = Field(default_factory=list)
    report: ReportView | None = None


class ExportResponse(WireModel):
    filename: str
    markdown: str


# -- Local / cloud mode selection ------------------------------------------


class ServiceMode(StrEnum):
    LOCAL = "local"
    CLOUD = "cloud"


class ServiceModes(WireModel):
    """Where each capability runs. Defaults keep everything on-device."""

    stt: ServiceMode = ServiceMode.LOCAL
    translation: ServiceMode = ServiceMode.LOCAL
    tts: ServiceMode = ServiceMode.LOCAL
    cloning: ServiceMode = ServiceMode.LOCAL


class ConnectionService(StrEnum):
    CLONING = "cloning"
    TTS = "tts"
    TRANSLATION = "translation"


class ConnectionState(WireModel):
    """Which credentials are configured for a cloud capability.

    Never carries the secret itself; ``detail`` explains what is missing.
    """

    service: ConnectionService
    configured: bool
    provider: str | None = None
    detail: str | None = None


class ConnectionTestRequest(WireModel):
    service: ConnectionService
    provider: str = Field(min_length=1, max_length=60)
    api_key: str | None = None
    base_url: str | None = None
    model: str | None = None


class ConnectionTestResult(WireModel):
    service: str
    provider: str
    ok: bool
    status: int | None = None
    latency_ms: float | None = None
    detail: str


class ConnectionTestAllResponse(WireModel):
    results: list[ConnectionTestResult] = Field(default_factory=list)
    tested_at: datetime = Field(default_factory=utc_now)


# -- Presentations ---------------------------------------------------------


class PresentationFormat(StrEnum):
    PDF = "pdf"
    DOCX = "docx"
    MD = "md"
    TXT = "txt"


class PresentationSection(WireModel):
    id: str
    title: str
    level: int = Field(default=2, ge=1, le=6)
    body: str = ""
    key_points: list[str] = Field(default_factory=list)
    word_count: int = Field(default=0, ge=0)
    budget_seconds: int = Field(default=0, ge=0)
    start_seconds: int = Field(default=0, ge=0)


class PresentationDocument(WireModel):
    filename: str
    format: PresentationFormat
    title: str
    sections: list[PresentationSection] = Field(default_factory=list)
    word_count: int = Field(default=0, ge=0)
    estimated_minutes: int = Field(default=0, ge=0)


class SettingsView(WireModel):
    """Effective runtime settings plus the raw persisted overrides."""

    tts_mode: str
    tts_voice: str
    tts_loaded: bool
    translator_engine: str
    overrides: dict[str, str] = Field(default_factory=dict)
    modes: ServiceModes = Field(default_factory=ServiceModes)
    connections: list[ConnectionState] = Field(default_factory=list)
    source_language: str = "auto"
    target_language: str = "en"
    mix_my_translated: float = Field(default=1.0, ge=0.0, le=1.0)
    mix_my_original: float = Field(default=0.2, ge=0.0, le=1.0)
    mix_their_cloned: float = Field(default=1.0, ge=0.0, le=1.0)
    mix_their_original: float = Field(default=0.2, ge=0.0, le=1.0)


class SettingUpdate(WireModel):
    value: str = Field(min_length=1, max_length=200)
