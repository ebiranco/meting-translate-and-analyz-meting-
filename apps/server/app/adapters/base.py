"""Abstract adapter contracts.

Every local or cloud capability (speech-to-text, translation, text-to-speech,
audio routing) is expressed as an adapter with the same lifecycle:

    descriptor -> load() -> use -> unload()

The rest of the application depends only on these interfaces, never on a
concrete engine. Phase 1 intentionally ships no implementations.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from typing import ClassVar

from pydantic import BaseModel, ConfigDict, Field

from app.domain.models import (
    AdapterKind,
    AudioFrame,
    AudioRoute,
    ProviderLocation,
    SpeechRequest,
    TranscriptionRequest,
    TranscriptSegment,
    TranslationRequest,
    TranslationResult,
)


class AdapterDescriptor(BaseModel):
    """Static metadata about an adapter, safe to expose over the API."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    id: str = Field(min_length=1, description="Stable identifier, e.g. 'faster-whisper'.")
    name: str = Field(min_length=1)
    version: str = "0.1.0"
    location: ProviderLocation = ProviderLocation.LOCAL
    languages: list[str] = Field(default_factory=list, description="BCP-47 tags, empty = any.")
    cpu_capable: bool = True


class AdapterUnavailableError(RuntimeError):
    """Raised when an adapter's engine, model or device is not available.

    The app must keep starting: the registry catches this per adapter and the
    health endpoint reports the affected capability as degraded.
    """


class BaseAdapter(ABC):
    """Common lifecycle for every adapter."""

    kind: ClassVar[AdapterKind]

    def __init__(self, descriptor: AdapterDescriptor) -> None:
        self.descriptor = descriptor
        self._loaded = False

    @property
    def is_loaded(self) -> bool:
        return self._loaded

    async def load(self) -> None:
        """Allocate models, devices or network clients. Idempotent."""
        self._loaded = True

    async def unload(self) -> None:
        """Release resources. Must tolerate being called when not loaded."""
        self._loaded = False

    def __repr__(self) -> str:
        return f"<{type(self).__name__} id={self.descriptor.id!r} loaded={self._loaded}>"


class STTAdapter(BaseAdapter):
    """Speech-to-text. Target implementation: faster-whisper on CPU (int8)."""

    kind = AdapterKind.STT

    @abstractmethod
    async def transcribe(self, request: TranscriptionRequest) -> list[TranscriptSegment]:
        """Turn buffered/streamed audio frames into transcript segments."""

    @abstractmethod
    async def stream(
        self, frames: AsyncIterator[AudioFrame], *, language: str | None = None
    ) -> AsyncIterator[TranscriptSegment]:
        """Consume a live audio stream, yielding partial and final segments."""


class TranslationAdapter(BaseAdapter):
    """Text translation. Target implementation: local MT model, optional cloud."""

    kind = AdapterKind.TRANSLATION

    @abstractmethod
    async def translate(self, request: TranslationRequest) -> TranslationResult:
        """Translate one utterance while preserving meeting context."""

    @abstractmethod
    async def translate_batch(self, requests: list[TranslationRequest]) -> list[TranslationResult]:
        """Translate a batch for transcript backfill and report generation."""


class TTSAdapter(BaseAdapter):
    """Text-to-speech with a hybrid local/cloud strategy."""

    kind = AdapterKind.TTS

    @abstractmethod
    def synthesize(self, request: SpeechRequest) -> AsyncIterator[bytes]:
        """Yield PCM16 audio chunks. Must stream so playback starts early."""

    @abstractmethod
    async def list_voices(self) -> list[str]:
        """Enumerate voices, including cloned voices when a cloud mode is on."""


class AudioRouter(BaseAdapter):
    """Routing between capture sources (mic/system loopback) and sinks."""

    kind = AdapterKind.AUDIO_ROUTER

    @abstractmethod
    async def list_inputs(self) -> list[str]:
        """List available capture devices."""

    @abstractmethod
    async def list_outputs(self) -> list[str]:
        """List available playback / virtual-cable devices."""

    @abstractmethod
    async def start_route(self, route: AudioRoute) -> None:
        """Begin forwarding audio for the given route."""

    @abstractmethod
    async def stop_route(self, route_id: str) -> None:
        """Stop and tear down a route."""

    @abstractmethod
    async def pump(self, frames: AsyncIterator[AudioFrame]) -> AsyncIterator[AudioFrame]:
        """Tap into the routed stream for STT and level metering."""
