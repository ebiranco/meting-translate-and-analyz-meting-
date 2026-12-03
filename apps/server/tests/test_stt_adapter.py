"""Tests for the faster-whisper STT adapter.

No real model weights, no network: the engine is replaced with a fake model and a scripted VAD.
"""

from __future__ import annotations

import math
import sys
from array import array
from collections.abc import AsyncIterator
from typing import Any
from uuid import UUID

import numpy as np
import pytest

from app.adapters.base import AdapterUnavailableError
from app.adapters.stt.faster_whisper import (
    DESCRIPTOR,
    FasterWhisperAdapter,
    _EnergyGate,
)
from app.core.config import Settings
from app.domain.models import AudioFrame, ProviderLocation, TranscriptionRequest

FRAME_SAMPLES = 1600  # 100 ms at 16 kHz


def _settings(**overrides: Any) -> Settings:
    base: dict[str, Any] = {
        "whisper_model": "tiny",
        "whisper_compute_type": "int8",
        "whisper_cpu_threads": 4,
        "whisper_beam_size": 1,
        "audio_sample_rate": 16_000,
        "audio_frame_ms": 100,
        "stt_partial_interval_ms": 200,
        "stt_max_buffer_ms": 30_000,
        "vad_enabled": True,
        "vad_threshold": 0.5,
        "vad_min_silence_ms": 100,
        "vad_min_speech_ms": 50,
    }
    base.update(overrides)
    return Settings(**base)


def _pcm(samples: int = FRAME_SAMPLES, value: int = 6000) -> bytes:
    return array("h", [value] * samples).tobytes()


def _frame(*, ts: int = 0, data: bytes | None = None) -> AudioFrame:
    return AudioFrame(
        data=_pcm() if data is None else data,
        sample_rate=16_000,
        timestamp_ms=ts,
    )


def _silence_frame(*, ts: int = 0) -> AudioFrame:
    """A full 100 ms frame of PCM16 silence (0-byte frames have zero duration)."""
    return _frame(ts=ts, data=_pcm(value=0))


async def _stream_of(frames: list[AudioFrame]) -> AsyncIterator[AudioFrame]:
    for frame in frames:
        yield frame


async def _empty_stream() -> AsyncIterator[AudioFrame]:
    if False:  # pragma: no cover - makes this a valid async generator
        yield _frame()


class FakeSegment:
    def __init__(
        self,
        text: str,
        start: float = 0.0,
        end: float = 0.5,
        avg_logprob: float | None = -0.1,
    ) -> None:
        self.text = text
        self.start = start
        self.end = end
        self.avg_logprob = avg_logprob


class FakeResult:
    def __init__(
        self,
        segments: list[FakeSegment],
        *,
        language: str = "en",
        language_probability: float = 0.97,
    ) -> None:
        self.segments = segments
        self.language = language
        self.language_probability = language_probability


class FakeModel:
    """Minimal stand-in for ``faster_whisper.WhisperModel``."""

    def __init__(
        self,
        texts: list[str] | None = None,
        *,
        segments: list[FakeSegment] | None = None,
        language: str = "en",
        error: Exception | None = None,
    ) -> None:
        self._texts = list(texts or [])
        self._segments = segments
        self._language = language
        self._error = error
        self.calls: list[tuple[Any, dict[str, Any]]] = []

    def transcribe(self, audio: Any, **kwargs: Any) -> FakeResult:
        self.calls.append((audio, kwargs))
        if self._error is not None:
            raise self._error
        if self._segments is not None:
            segments = self._segments
        else:
            index = min(len(self.calls) - 1, len(self._texts) - 1)
            segments = [FakeSegment(self._texts[index])]
        return FakeResult(segments, language=self._language)


class ScriptedVad:
    """VAD stub whose answers are scripted per call."""

    def __init__(self, flags: list[bool]) -> None:
        self._flags = list(flags)
        self.calls = 0

    def is_speech(self, frame: AudioFrame) -> bool:
        index = min(self.calls, len(self._flags) - 1)
        self.calls += 1
        return self._flags[index]


async def _loaded_adapter(
    *,
    model: FakeModel | None = None,
    vad: Any | None = None,
    settings: Settings | None = None,
) -> tuple[FasterWhisperAdapter, FakeModel]:
    model = model or FakeModel(["hello"])
    calls: list[tuple[Any, dict[str, Any]]] = []

    def factory(*args: Any, **kwargs: Any) -> FakeModel:
        calls.append((args, kwargs))
        return model

    adapter = FasterWhisperAdapter(
        settings=settings or _settings(),
        model_factory=factory,
        vad=vad,
    )
    await adapter.load()
    return adapter, model


# --- descriptor & lifecycle ------------------------------------------------


def test_descriptor_metadata() -> None:
    assert DESCRIPTOR.id == "faster-whisper"
    assert DESCRIPTOR.name == "faster-whisper (CTranslate2)"
    assert DESCRIPTOR.location is ProviderLocation.LOCAL
    assert DESCRIPTOR.cpu_capable is True


async def test_load_is_idempotent_and_passes_cpu_kwargs() -> None:
    calls: list[tuple[tuple[Any, ...], dict[str, Any]]] = []
    model = FakeModel(["hi"])

    def factory(*args: Any, **kwargs: Any) -> FakeModel:
        calls.append((args, kwargs))
        return model

    adapter = FasterWhisperAdapter(settings=_settings(), model_factory=factory)
    await adapter.load()
    await adapter.load()

    assert len(calls) == 1
    args, kwargs = calls[0]
    assert args == ("tiny",)
    assert kwargs == {"device": "cpu", "compute_type": "int8", "cpu_threads": 4}
    assert adapter.is_loaded is True


async def test_load_raises_when_factory_fails() -> None:
    def factory(*args: Any, **kwargs: Any) -> FakeModel:
        raise RuntimeError("model files missing")

    adapter = FasterWhisperAdapter(settings=_settings(), model_factory=factory)
    with pytest.raises(AdapterUnavailableError):
        await adapter.load()
    assert adapter.is_loaded is False


async def test_load_raises_when_engine_import_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    # ``None`` in sys.modules makes ``import faster_whisper`` raise ImportError without
    # touching the real package.
    monkeypatch.setitem(sys.modules, "faster_whisper", None)
    adapter = FasterWhisperAdapter(settings=_settings())
    with pytest.raises(AdapterUnavailableError):
        await adapter.load()
    assert adapter.is_loaded is False


async def test_unload_before_load_and_twice_is_safe() -> None:
    adapter = FasterWhisperAdapter(settings=_settings(), model_factory=lambda *a, **kw: FakeModel())
    await adapter.unload()
    assert adapter.is_loaded is False
    await adapter.unload()
    assert adapter.is_loaded is False

    await adapter.load()
    await adapter.unload()
    await adapter.unload()
    assert adapter.is_loaded is False
    with pytest.raises(AdapterUnavailableError):
        await adapter.transcribe(TranscriptionRequest(frames=[_frame()]))


# --- batch transcription ---------------------------------------------------


async def test_transcribe_maps_segments() -> None:
    model = FakeModel(
        segments=[
            FakeSegment("  hello there  ", start=0.0, end=1.25, avg_logprob=-0.1),
            FakeSegment("   ", start=1.3, end=1.4, avg_logprob=-0.2),
        ],
        language="en",
    )
    adapter, _ = await _loaded_adapter(model=model)

    segments = await adapter.transcribe(
        TranscriptionRequest(frames=[_frame(ts=0)], language="de", session_id=None)
    )

    assert len(segments) == 1
    segment = segments[0]
    assert segment.text == "hello there"
    assert segment.session_id == "adhoc"
    assert segment.language == "de"
    assert (segment.start_ms, segment.end_ms) == (0, 1250)
    assert segment.confidence == pytest.approx(math.exp(-0.1))
    assert segment.is_final is True
    UUID(segment.id)

    audio, kwargs = model.calls[0]
    assert isinstance(audio, np.ndarray)
    assert audio.dtype == np.float32
    assert audio.size == FRAME_SAMPLES
    assert kwargs["language"] == "de"
    assert kwargs["vad_filter"] is False


async def test_transcribe_falls_back_to_detected_language() -> None:
    model = FakeModel(segments=[FakeSegment("bonjour")], language="fr")
    adapter, _ = await _loaded_adapter(model=model)

    segments = await adapter.transcribe(
        TranscriptionRequest(frames=[_frame()], language=None, session_id="session-1")
    )

    assert segments[0].language == "fr"
    assert segments[0].session_id == "session-1"
    assert segments[0].id != str(UUID(int=0))


async def test_transcribe_empty_audio_returns_empty() -> None:
    adapter, model = await _loaded_adapter()
    assert await adapter.transcribe(TranscriptionRequest(frames=[])) == []
    assert model.calls == []


async def test_transcribe_requires_loaded_model() -> None:
    adapter = FasterWhisperAdapter(settings=_settings())
    with pytest.raises(AdapterUnavailableError):
        await adapter.transcribe(TranscriptionRequest(frames=[_frame()]))


# --- streaming -------------------------------------------------------------


async def test_stream_emits_partials_with_stable_id_then_final() -> None:
    model = FakeModel(["hel", "hello", "hello world"])
    vad = ScriptedVad([True, True, True, True, False])
    adapter, _ = await _loaded_adapter(model=model, vad=vad)

    frames = [
        _frame(ts=0),
        _frame(ts=100),
        _frame(ts=200),
        _frame(ts=300),
        _silence_frame(ts=400),
    ]
    segments = [segment async for segment in adapter.stream(_stream_of(frames), language="en")]

    assert len(segments) == 3
    partials = [segment for segment in segments if not segment.is_final]
    finals = [segment for segment in segments if segment.is_final]

    assert [segment.text for segment in partials] == ["hel", "hello"]
    assert len({segment.id for segment in partials}) == 1
    assert all(segment.text for segment in partials)

    assert len(finals) == 1
    assert finals[0].text == "hello world"
    assert finals[0].start_ms == 0
    assert finals[0].end_ms == 500
    assert finals[0].id not in {segment.id for segment in partials}
    assert finals[0].session_id == "adhoc"
    assert len(model.calls) == 3


async def test_stream_skips_empty_partial_text() -> None:
    model = FakeModel(["   ", "hello"])
    vad = ScriptedVad([True, True, False])
    adapter, _ = await _loaded_adapter(model=model, vad=vad)

    frames = [_frame(ts=0), _frame(ts=100), _silence_frame(ts=200)]
    segments = [segment async for segment in adapter.stream(_stream_of(frames))]

    assert len(segments) == 1
    assert segments[0].text == "hello"
    assert segments[0].is_final is True


async def test_stream_splits_utterances_and_flushes_tail() -> None:
    model = FakeModel(["a", "aa", "b", "bb"])
    vad = ScriptedVad([True, True, False, True, True, False])
    adapter, _ = await _loaded_adapter(model=model, vad=vad)

    frames = [
        _frame(ts=0),
        _frame(ts=100),
        _silence_frame(ts=200),
        _frame(ts=300),
        _frame(ts=400),
        _silence_frame(ts=500),
    ]
    segments = [segment async for segment in adapter.stream(_stream_of(frames))]

    partials = [segment for segment in segments if not segment.is_final]
    finals = [segment for segment in segments if segment.is_final]

    assert [segment.text for segment in finals] == ["aa", "bb"]
    assert len({segment.id for segment in partials}) == 2
    assert len({segment.id for segment in finals}) == 2
    assert finals[0].start_ms == 0
    assert finals[1].start_ms == 300


async def test_stream_flushes_tail_without_trailing_silence() -> None:
    model = FakeModel(["tail"])
    vad = ScriptedVad([True, True, True])
    adapter, _ = await _loaded_adapter(model=model, vad=vad)

    frames = [_frame(ts=0), _frame(ts=100), _frame(ts=200)]
    segments = [segment async for segment in adapter.stream(_stream_of(frames))]

    finals = [segment for segment in segments if segment.is_final]
    assert [segment.text for segment in finals] == ["tail"]
    assert segments[0].is_final is False


async def test_stream_empty_input_yields_nothing() -> None:
    adapter, model = await _loaded_adapter(vad=ScriptedVad([True]))

    assert [segment async for segment in adapter.stream(_empty_stream())] == []

    empty_frames = [_frame(data=b""), _frame(ts=0, data=b"")]
    assert [segment async for segment in adapter.stream(_stream_of(empty_frames))] == []
    assert model.calls == []


async def test_stream_requires_loaded_model() -> None:
    adapter = FasterWhisperAdapter(settings=_settings(), vad=ScriptedVad([True]))
    with pytest.raises(AdapterUnavailableError):
        [segment async for segment in adapter.stream(_stream_of([_frame()]))]


# --- energy gate fallback --------------------------------------------------


def test_energy_gate_detects_loud_and_quiet_frames() -> None:
    gate = _EnergyGate(0.5)
    quiet = AudioFrame(data=b"\x00\x00" * 800)
    loud = _frame()

    assert gate.is_speech(quiet) is False
    assert gate.is_speech(loud) is True
    assert gate.is_speech(b"") is False
