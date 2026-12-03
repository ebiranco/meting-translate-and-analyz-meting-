"""faster-whisper STT adapter (CTranslate2, CPU-only, int8).

Design notes:

* The engine is imported **inside** :meth:`FasterWhisperAdapter.load`, so importing this module
  is cheap and never initialises CTranslate2.
* Blocking inference runs in a worker thread via :func:`asyncio.to_thread`; the async surface
  stays intact and the event loop is never blocked.
* The adapter works fully offline. Model loading is the only heavy step and happens once per
  application lifespan.
* Tests inject a ``model_factory`` and a ``vad`` so no real weights or network are required.
"""

from __future__ import annotations

import asyncio
import importlib
import math
import sys
from array import array
from collections.abc import AsyncIterator, Callable
from typing import Any
from uuid import uuid4

from app.adapters.base import AdapterDescriptor, AdapterUnavailableError, STTAdapter
from app.core.config import Settings, get_settings
from app.domain.models import (
    AudioFrame,
    ProviderLocation,
    TranscriptionRequest,
    TranscriptSegment,
)

_ADHOC_SESSION_ID = "adhoc"
#: Candidate module paths for a Silero VAD implementation. Missing modules are tolerated so the
#: adapter degrades to the built-in energy gate instead of failing to load.
_VAD_MODULE_CANDIDATES = ("app.adapters.audio.vad", "app.adapters.audio", "silero_vad")

DESCRIPTOR = AdapterDescriptor(
    id="faster-whisper",
    name="faster-whisper (CTranslate2)",
    version="0.1.0",
    location=ProviderLocation.LOCAL,
    languages=[],  # empty = any language
    cpu_capable=True,
)


class _EnergyGate:
    """Dependency-free VAD fallback used when Silero is not installed.

    The gate maps ``settings.vad_threshold`` (0..1) onto an RMS level between about -42 dBFS
    and -21 dBFS, which is a reasonable starting point for a WASAPI microphone capture.
    """

    def __init__(self, threshold: float = 0.5) -> None:
        self.threshold = max(0.0, min(1.0, threshold))

    @property
    def _amplitude_threshold(self) -> float:
        return 0.01 + 0.09 * self.threshold

    def is_speech(self, frame: AudioFrame | bytes | bytearray) -> bool:
        data = frame.data if isinstance(frame, AudioFrame) else bytes(frame)
        samples = array("h")
        samples.frombytes(data[: len(data) - (len(data) % 2)])
        if sys.byteorder == "big":
            samples.byteswap()
        if not samples:
            return False
        mean_square = sum(sample * sample for sample in samples) / len(samples)
        rms = math.sqrt(mean_square) / 32_768.0
        return rms >= self._amplitude_threshold


class FasterWhisperAdapter(STTAdapter):
    """CPU-only speech-to-text backed by faster-whisper / CTranslate2."""

    def __init__(
        self,
        settings: Settings | None = None,
        model_factory: Callable[..., Any] | None = None,
        vad: Any | None = None,
    ) -> None:
        super().__init__(DESCRIPTOR)
        self._settings = settings or get_settings()
        self._model_factory = model_factory
        self._provided_vad = vad
        self._vad = vad
        # The model object is engine-defined; ``Any`` keeps the adapter boundary engine-agnostic.
        self._model: Any | None = None

    # --- lifecycle ---------------------------------------------------------

    async def load(self) -> None:
        """Import the engine and allocate the model. Safe to call twice."""
        if self._loaded and self._model is not None:
            return
        model = await asyncio.to_thread(self._build_model)
        self._model = model
        self._vad = self._build_vad()
        self._loaded = True

    async def unload(self) -> None:
        """Drop the model and VAD. Tolerates being called before ``load()``."""
        self._model = None
        self._vad = self._provided_vad
        self._loaded = False

    def _build_model(self) -> Any:
        settings = self._settings
        factory = self._model_factory
        try:
            if factory is None:
                from faster_whisper import WhisperModel

                factory = WhisperModel
            return factory(
                settings.whisper_model,
                device="cpu",
                compute_type=settings.whisper_compute_type,
                cpu_threads=settings.whisper_cpu_threads,
            )
        except AdapterUnavailableError:
            raise
        except Exception as exc:  # import errors, bad compute type, missing weights, ...
            raise AdapterUnavailableError(
                f"faster-whisper model {settings.whisper_model!r} is unavailable: {exc}"
            ) from exc

    def _build_vad(self) -> Any | None:
        if self._provided_vad is not None:
            return self._provided_vad
        if not self._settings.vad_enabled:
            return None
        for module_name in _VAD_MODULE_CANDIDATES:
            try:
                module = importlib.import_module(module_name)
            except Exception:
                continue
            factory = getattr(module, "SileroVad", None)
            if factory is None:
                continue
            try:
                return factory()
            except Exception:
                continue
        return _EnergyGate(self._settings.vad_threshold)

    # --- batch transcription ----------------------------------------------

    async def transcribe(self, request: TranscriptionRequest) -> list[TranscriptSegment]:
        """Transcribe buffered frames in a worker thread."""
        model = self._require_model()
        pcm = b"".join(frame.data for frame in request.frames)
        if not pcm:
            return []
        return await asyncio.to_thread(
            self._transcribe_sync,
            model,
            pcm,
            language=request.language,
            session_id=request.session_id or _ADHOC_SESSION_ID,
            offset_ms=0,
        )

    # --- streaming transcription ------------------------------------------

    async def stream(
        self, frames: AsyncIterator[AudioFrame], *, language: str | None = None
    ) -> AsyncIterator[TranscriptSegment]:
        """Yield partial transcripts every interval and finals on VAD endpoint."""
        model = self._require_model()
        settings = self._settings

        buffer = bytearray()
        utterance_id: str | None = None
        utterance_start_ms = 0
        speech_ms = 0
        silence_ms = 0
        partial_at_ms = 0
        sample_rate = settings.audio_sample_rate
        consumed_ms = 0

        async for frame in frames:
            frame_ms = _frame_duration_ms(frame)
            if frame.sample_rate:
                sample_rate = frame.sample_rate
            if utterance_id is None:
                utterance_id = str(uuid4())
                utterance_start_ms = frame.timestamp_ms if frame.timestamp_ms > 0 else consumed_ms
                speech_ms = 0
                silence_ms = 0
                partial_at_ms = 0
            if frame.data:
                buffer.extend(frame.data)
            consumed_ms += frame_ms

            if self._is_speech(frame):
                speech_ms += frame_ms
                silence_ms = 0
            else:
                silence_ms += frame_ms

            buffer_ms = _buffer_duration_ms(len(buffer), sample_rate)
            has_speech = speech_ms >= settings.vad_min_speech_ms

            if silence_ms >= settings.vad_min_silence_ms and not has_speech:
                # Leading silence/noise: drop it so the buffer cannot grow without speech.
                buffer.clear()
                utterance_id = None
                continue

            ended = silence_ms >= settings.vad_min_silence_ms and has_speech
            too_long = buffer_ms >= settings.stt_max_buffer_ms

            if ended or too_long:
                if has_speech:
                    for segment in await self._decode(
                        buffer,
                        model,
                        language=language,
                        offset_ms=utterance_start_ms,
                        final=True,
                        segment_id=None,
                    ):
                        yield segment
                buffer.clear()
                utterance_id = None
                continue

            if has_speech and buffer_ms - partial_at_ms >= settings.stt_partial_interval_ms:
                partial_at_ms = buffer_ms
                for segment in await self._decode(
                    buffer,
                    model,
                    language=language,
                    offset_ms=utterance_start_ms,
                    final=False,
                    segment_id=utterance_id,
                ):
                    yield segment

        # Flush the tail so the last utterance is not lost when the stream closes.
        if buffer and speech_ms >= settings.vad_min_speech_ms:
            for segment in await self._decode(
                buffer,
                model,
                language=language,
                offset_ms=utterance_start_ms,
                final=True,
                segment_id=None,
            ):
                yield segment

    # --- internals ---------------------------------------------------------

    async def _decode(
        self,
        pcm: bytes | bytearray,
        model: Any,
        *,
        language: str | None,
        offset_ms: int,
        final: bool,
        segment_id: str | None,
    ) -> list[TranscriptSegment]:
        if not pcm:
            return []
        segments = await asyncio.to_thread(
            self._transcribe_sync,
            model,
            bytes(pcm),
            language=language,
            session_id=_ADHOC_SESSION_ID,
            offset_ms=offset_ms,
        )
        if final:
            return segments
        partials = [
            segment.model_copy(update={"id": segment_id or segment.id, "is_final": False})
            for segment in segments
        ]
        return partials

    def _transcribe_sync(
        self,
        model: Any,
        pcm: bytes,
        *,
        language: str | None,
        session_id: str,
        offset_ms: int,
    ) -> list[TranscriptSegment]:
        audio = _pcm16_to_float32(pcm)
        result = model.transcribe(
            audio,
            language=language,
            beam_size=self._settings.whisper_beam_size,
            vad_filter=False,
            condition_on_previous_text=False,
        )
        detected = language or getattr(result, "language", None) or "en"
        segments: list[TranscriptSegment] = []
        for raw in getattr(result, "segments", ()) or ():
            text = (getattr(raw, "text", "") or "").strip()
            if not text:
                continue
            start_ms = offset_ms + _seconds_to_ms(getattr(raw, "start", 0.0))
            end_ms = offset_ms + _seconds_to_ms(getattr(raw, "end", 0.0))
            segments.append(
                TranscriptSegment(
                    id=str(uuid4()),
                    session_id=session_id,
                    language=detected,
                    text=text,
                    start_ms=max(0, start_ms),
                    end_ms=max(0, max(start_ms, end_ms)),
                    confidence=_confidence(getattr(raw, "avg_logprob", None)),
                    is_final=True,
                )
            )
        return segments

    def _require_model(self) -> Any:
        if self._model is None:
            raise AdapterUnavailableError("faster-whisper model is not loaded")
        return self._model

    def _is_speech(self, frame: AudioFrame) -> bool:
        vad = self._vad
        if vad is None:
            return True
        return _vad_decision(vad, frame, self._settings.vad_threshold)


# --- module helpers --------------------------------------------------------


def _seconds_to_ms(seconds: Any) -> int:
    try:
        return int(round(float(seconds) * 1000))
    except (TypeError, ValueError, OverflowError):
        return 0


def _confidence(avg_logprob: Any) -> float | None:
    """Convert faster-whisper's average log-probability to a 0..1 confidence."""
    if avg_logprob is None:
        return None
    try:
        value = math.exp(float(avg_logprob))
    except (TypeError, ValueError, OverflowError):
        return None
    return max(0.0, min(1.0, value))


def _frame_duration_ms(frame: AudioFrame) -> int:
    block = 2 * max(1, frame.channels)
    samples = len(frame.data) // block
    return max(0, int(round(samples * 1000 / frame.sample_rate)))


def _buffer_duration_ms(num_bytes: int, sample_rate: int) -> int:
    if sample_rate <= 0:
        return 0
    return int(round((num_bytes // 2) * 1000 / sample_rate))


def _pcm16_to_float32(pcm: bytes) -> Any:
    """Convert little-endian PCM16 bytes to float32 samples for faster-whisper."""
    try:
        import numpy as np
    except ImportError:  # pragma: no cover - numpy ships with faster-whisper
        return pcm
    usable = pcm[: len(pcm) - (len(pcm) % 2)]
    samples = np.frombuffer(usable, dtype="<i2")
    return samples.astype(np.float32) / 32_768.0


def _vad_decision(vad: Any, frame: AudioFrame, threshold: float) -> bool:
    """Normalise the contract of an injected VAD object.

    Accepted shapes: ``is_speech(frame) -> bool``, ``speech_probability(frame) -> float``,
    ``probability(frame) -> float`` or a plain callable. ``frame`` is passed first and, if the
    call rejects it with ``TypeError``, raw ``frame.data`` is tried instead.
    """
    candidates: list[Callable[..., Any]] = []
    for name in ("is_speech", "speech_probability", "probability"):
        method = getattr(vad, name, None)
        if callable(method):
            candidates.append(method)
    if callable(vad):
        candidates.append(vad)

    for method in candidates:
        try:
            value = method(frame)
        except TypeError:
            try:
                value = method(frame.data)
            except TypeError:
                continue
        if isinstance(value, bool):
            return value
        try:
            return float(value) >= threshold
        except (TypeError, ValueError):
            continue
    return True
