"""Tests for the Windows audio router and the VAD fallback.

Everything runs without PortAudio, ONNX weights or network access: devices and
ONNX sessions are injected fakes.
"""

from __future__ import annotations

import sys
from collections.abc import AsyncIterator, Iterable
from pathlib import Path
from typing import Any

import pytest

from app.adapters.audio.vad import SileroVad
from app.adapters.audio.wasapi import WasapiAudioRouter
from app.adapters.base import AdapterUnavailableError
from app.core.config import Settings
from app.domain.models import AudioFrame, AudioRoute, DeviceKind


def _settings(**overrides: Any) -> Settings:
    """Settings isolated from ``apps/server/.env`` and process environment."""
    return Settings(_env_file=None, **overrides)


def _routes(*routes: AudioRoute) -> dict[str, AudioRoute]:
    return {route.id: route for route in routes}


DEVICES: list[dict[str, Any]] = [
    {
        "id": "mic-usb",
        "name": "Microphone (USB Audio)",
        "channels": 1,
        "samplerate": 16_000,
        "kind": "input",
        "is_default": True,
        "is_loopback": False,
    },
    {
        "id": "spk-realtek",
        "name": "Speakers (Realtek(R) Audio)",
        "channels": 2,
        "samplerate": 48_000,
        "kind": "output",
        "is_default": True,
        "is_loopback": False,
    },
    {
        "id": "cable-in",
        "name": "CABLE Input (VB-Audio Virtual Cable)",
        "channels": 2,
        "samplerate": 48_000,
        "kind": "output",
        "is_default": False,
        "is_loopback": False,
    },
    {
        "id": "stereo-mix",
        "name": "Stereo Mix (Realtek(R) Audio)",
        "channels": 2,
        "samplerate": 48_000,
        "kind": "input",
        "is_default": False,
        "is_loopback": False,
    },
    {
        "id": "cable-out",
        "name": "CABLE Output (VB-Audio Virtual Cable)",
        "channels": 2,
        "samplerate": 48_000,
        "kind": "input",
        "is_default": False,
        "is_loopback": False,
    },
    {
        "id": "what-u-hear",
        "name": "What U Hear (Sound Blaster)",
        "channels": 2,
        "samplerate": 44_100,
        "kind": "input",
        "is_default": False,
        "is_loopback": False,
    },
    {
        "id": "flagged-loopback",
        "name": "Custom Capture Endpoint",
        "channels": 1,
        "samplerate": 16_000,
        "kind": "input",
        "is_default": False,
        "is_loopback": True,
    },
]


def fake_devices() -> list[dict[str, Any]]:
    return [dict(device) for device in DEVICES]


def _route(**overrides: Any) -> AudioRoute:
    payload: dict[str, Any] = {
        "id": "route-1",
        "source": "microphone",
        "sink": "speaker",
    }
    payload.update(overrides)
    return AudioRoute(**payload)


async def _emit(frames: Iterable[AudioFrame]) -> AsyncIterator[AudioFrame]:
    for frame in frames:
        yield frame


# --- WASAPI router ---------------------------------------------------------


async def test_descriptor_is_local_and_cpu_capable() -> None:
    router = WasapiAudioRouter()

    assert router.descriptor.id == "wasapi"
    assert router.descriptor.name == "WASAPI audio router"
    assert router.descriptor.location.value == "local"
    assert router.descriptor.cpu_capable is True


async def test_missing_sounddevice_degrades_without_raising(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setitem(sys.modules, "sounddevice", None)
    router = WasapiAudioRouter(settings=_settings())

    await router.load()

    assert router.available is False
    assert router.detail == "sounddevice not installed"
    devices = await router.devices()
    assert devices.available is False
    assert devices.detail == "sounddevice not installed"
    assert devices.inputs == []
    assert devices.outputs == []
    assert devices.loopback == []
    with pytest.raises(AdapterUnavailableError):
        await router.start_route(_route())


async def test_injected_provider_makes_router_available() -> None:
    router = WasapiAudioRouter(device_provider=fake_devices)

    await router.load()

    assert router.available is True
    assert router.detail is None
    assert await router.list_inputs() == ["Microphone (USB Audio)"]
    assert await router.list_outputs() == [
        "Speakers (Realtek(R) Audio)",
        "CABLE Input (VB-Audio Virtual Cable)",
    ]


async def test_devices_split_inputs_outputs_and_loopback() -> None:
    router = WasapiAudioRouter(device_provider=fake_devices)
    await router.load()

    response = await router.devices()

    assert response.available is True
    assert response.detail is None
    assert [device.id for device in response.inputs] == ["mic-usb"]
    assert [device.id for device in response.outputs] == ["spk-realtek", "cable-in"]
    assert [device.id for device in response.loopback] == [
        "stereo-mix",
        "cable-out",
        "what-u-hear",
        "flagged-loopback",
    ]
    assert all(device.kind is DeviceKind.INPUT for device in response.inputs)
    assert all(device.kind is DeviceKind.OUTPUT for device in response.outputs)
    assert all(device.kind is DeviceKind.LOOPBACK for device in response.loopback)
    assert all(device.is_loopback for device in response.loopback)
    assert response.inputs[0].is_default is True
    assert response.inputs[0].sample_rate == 16_000


async def test_voicemeeter_status_detects_vb_audio_at_48k() -> None:
    router = WasapiAudioRouter(device_provider=fake_devices)
    await router.load()

    status = await router.voicemeeter_status()

    assert status.detected is True
    assert status.driver == "VB-Audio Virtual Cable"
    assert [device.name for device in status.devices] == [
        "CABLE Input (VB-Audio Virtual Cable)",
        "CABLE Output (VB-Audio Virtual Cable)",
    ]
    assert status.sample_rate == 48_000
    assert status.sample_rate_locked is True
    assert status.target_sample_rate == 48_000
    assert status.hands_free_disabled is None


async def test_voicemeeter_status_reports_missing_virtual_driver() -> None:
    router = WasapiAudioRouter(
        device_provider=lambda: [
            {
                "id": "mic-usb",
                "name": "Microphone (USB Audio)",
                "channels": 1,
                "samplerate": 48_000,
                "kind": "input",
                "is_default": True,
                "is_loopback": False,
            }
        ]
    )
    await router.load()

    status = await router.voicemeeter_status()

    assert status.detected is False
    assert status.devices == []
    assert status.detail is not None
    assert "not detected" in status.detail.casefold()


async def test_duplicate_host_api_endpoints_are_collapsed() -> None:
    router = WasapiAudioRouter(
        device_provider=lambda: [
            {
                "id": "ds",
                "name": "VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)",
                "channels": 8,
                "samplerate": 44_100,
                "kind": "output",
                "is_default": False,
                "is_loopback": False,
            },
            {
                "id": "wasapi",
                "name": "VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)",
                "channels": 2,
                "samplerate": 48_000,
                "kind": "output",
                "is_default": False,
                "is_loopback": False,
            },
            {
                "id": "mme",
                "name": "Voicemeeter Input (VB-Audio Voi",
                "channels": 8,
                "samplerate": 44_100,
                "kind": "output",
                "is_default": False,
                "is_loopback": False,
            },
        ]
    )
    await router.load()

    response = await router.devices()

    assert len(response.outputs) == 1
    assert response.outputs[0].sample_rate == 48_000
    assert response.outputs[0].id == "wasapi"


async def test_voicemeeter_status_surfaces_hands_free_profile() -> None:
    router = WasapiAudioRouter(
        device_provider=lambda: [
            {
                "id": "vaio",
                "name": "VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)",
                "channels": 2,
                "samplerate": 48_000,
                "kind": "output",
                "is_default": False,
                "is_loopback": False,
            },
            {
                "id": "airpods",
                "name": (
                    "Headset (@System32\\drivers\\bthhfenum.sys,#2;%1 Hands-Free AG Audio%0"
                    ";(AirPods Pro))"
                ),
                "channels": 1,
                "samplerate": 8_000,
                "kind": "output",
                "is_default": False,
                "is_loopback": False,
            },
        ]
    )
    await router.load()

    status = await router.voicemeeter_status()

    assert status.hands_free_disabled is False
    assert len(status.hands_free_devices) == 1
    assert "Hands-Free AG Audio" in status.hands_free_devices[0]


async def test_voicemeeter_status_flags_a_non_48k_endpoint() -> None:
    router = WasapiAudioRouter(
        device_provider=lambda: [
            {
                "id": "vaio",
                "name": "VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)",
                "channels": 2,
                "samplerate": 44_100,
                "kind": "output",
                "is_default": False,
                "is_loopback": False,
            }
        ]
    )
    await router.load()

    status = await router.voicemeeter_status()

    assert status.detected is True
    assert status.driver == "Voicemeeter"
    assert status.sample_rate == 44_100
    assert status.sample_rate_locked is False


async def test_device_metadata_is_clamped_to_valid_ranges() -> None:
    router = WasapiAudioRouter(
        device_provider=lambda: [
            {
                "id": "weird",
                "name": "Odd Endpoint",
                "channels": 0,
                "samplerate": 0,
                "kind": "output",
                "is_default": False,
                "is_loopback": False,
            }
        ]
    )
    await router.load()

    response = await router.devices()

    assert response.outputs[0].channels == 1
    assert response.outputs[0].sample_rate == 16_000


async def test_feedback_guard_rejects_system_capture_into_its_own_speakers() -> None:
    settings = _settings(
        audio_output_device="Speakers (Realtek(R) Audio)",
        audio_loopback_device="Stereo Mix (Realtek(R) Audio)",
    )
    router = WasapiAudioRouter(settings=settings, device_provider=fake_devices)
    await router.load()

    with pytest.raises(ValueError, match="feedback loop"):
        await router.start_route(_route(id="unsafe", source="system", sink="speaker"))
    assert router.routes == {}


async def test_feedback_guard_allows_distinct_output_endpoints() -> None:
    settings = _settings(
        audio_output_device="CABLE Input (VB-Audio Virtual Cable)",
        audio_loopback_device="Stereo Mix (Realtek(R) Audio)",
    )
    router = WasapiAudioRouter(settings=settings, device_provider=fake_devices)
    await router.load()

    await router.start_route(_route(id="safe", source="system", sink="speaker"))
    assert list(router.routes) == ["safe"]


async def test_route_lifecycle_tracks_and_stops_routes() -> None:
    router = WasapiAudioRouter(device_provider=fake_devices)
    await router.load()

    microphone = _route(id="mic", source="microphone", sink="buffer")
    system = _route(id="sys", source="system", sink="virtual-cable")
    await router.start_route(microphone)
    await router.start_route(system)
    assert router.routes == _routes(microphone, system)

    await router.stop_route("mic")
    assert list(router.routes) == ["sys"]

    await router.stop_route("never-started")  # tolerated
    assert list(router.routes) == ["sys"]

    await router.unload()
    assert router.routes == {}
    assert router.is_loaded is False


async def test_unload_before_load_is_safe_and_idempotent() -> None:
    router = WasapiAudioRouter(device_provider=fake_devices)

    await router.unload()
    await router.unload()
    assert router.routes == {}

    await router.load()
    await router.load()
    await router.start_route(_route(id="mic"))
    await router.unload()
    await router.unload()
    assert router.routes == {}


async def test_pump_passes_every_frame_through_unchanged() -> None:
    router = WasapiAudioRouter()
    await router.unload()  # pumping needs no device backend

    frames = [
        AudioFrame(data=b"\x01\x00\x02\x00", timestamp_ms=0),
        AudioFrame(data=b"\x03\x00", timestamp_ms=20),
        AudioFrame(data=b"", timestamp_ms=40),
    ]
    pumped = [frame async for frame in router.pump(_emit(frames))]

    assert pumped == frames
    assert all(out is src for out, src in zip(pumped, frames, strict=True))


async def test_pump_does_not_buffer() -> None:
    router = WasapiAudioRouter()
    produced: list[int] = []
    consumed: list[int] = []

    async def source() -> AsyncIterator[AudioFrame]:
        for index in range(3):
            produced.append(index)
            yield AudioFrame(data=bytes([index]), timestamp_ms=index)

    async for frame in router.pump(source()):
        consumed.append(frame.timestamp_ms)
        # No lookahead: a frame is delivered before the next one is pulled.
        assert len(produced) == len(consumed)

    assert consumed == [0, 1, 2]


# --- VAD -------------------------------------------------------------------


def _pcm16(samples: Iterable[int]) -> bytes:
    data = bytearray()
    for sample in samples:
        data += int(sample).to_bytes(2, "little", signed=True)
    return bytes(data)


def _square_wave(amplitude: int, sample_count: int) -> bytes:
    return _pcm16(amplitude if index % 2 == 0 else -amplitude for index in range(sample_count))


def test_vad_energy_fallback_distinguishes_silence_from_speech() -> None:
    vad = SileroVad(settings=_settings(vad_threshold=0.5))
    vad.load()

    assert vad.available is True
    assert vad.engine == "energy"
    assert vad.is_speech(bytes(640)) is False
    assert vad.is_speech(_square_wave(20_000, 320)) is True
    assert vad.is_speech(_square_wave(200, 320)) is False
    assert vad.is_speech(b"") is False
    assert vad.is_speech(AudioFrame(data=_square_wave(20_000, 320))) is True
    with pytest.raises(TypeError):
        vad.is_speech(object())  # type: ignore[arg-type]


def test_vad_threshold_comes_from_settings() -> None:
    quiet = _square_wave(2_000, 320)  # RMS ~0.061

    strict = SileroVad(settings=_settings(vad_threshold=0.5))
    lenient = SileroVad(settings=_settings(vad_threshold=0.05))

    assert strict.is_speech(quiet) is False
    assert lenient.is_speech(quiet) is True


def test_vad_ignores_missing_model_and_falls_back(tmp_path: Path) -> None:
    missing = tmp_path / "silero_vad.onnx"
    vad = SileroVad(settings=_settings(), model_path=missing)

    vad.load()

    assert vad.engine == "energy"
    assert vad.available is True
    assert vad.is_speech(_square_wave(20_000, 320)) is True


class _FakeInput:
    def __init__(self, name: str) -> None:
        self.name = name


class _FakeSession:
    """Stand-in for an onnxruntime InferenceSession; no NumPy, no weights."""

    def __init__(self, probability: float) -> None:
        self.probability = probability
        self.calls = 0

    def get_inputs(self) -> list[_FakeInput]:
        return [_FakeInput("input"), _FakeInput("state"), _FakeInput("sr")]

    def run(self, outputs: Any, feed: dict[str, Any]) -> list[Any]:
        self.calls += 1
        assert "input" in feed
        assert list(feed["sr"].shape) == [1]
        return [[[self.probability]], [[0.0]]]


def test_vad_uses_injected_silero_session_when_probability_is_high() -> None:
    session = _FakeSession(probability=0.92)
    vad = SileroVad(session_factory=lambda: session)

    vad.load()

    assert vad.engine == "silero"
    assert vad.available is True
    assert vad.is_speech(_square_wave(1_000, 512)) is True
    assert session.calls >= 1


def test_vad_silero_session_low_probability_is_silence() -> None:
    vad = SileroVad(session_factory=lambda: _FakeSession(probability=0.01))

    vad.load()

    assert vad.engine == "silero"
    assert vad.is_speech(_square_wave(1_000, 512)) is False


def test_vad_reset_is_safe_before_and_after_load() -> None:
    vad = SileroVad(session_factory=lambda: _FakeSession(probability=0.9))

    vad.reset()
    vad.load()
    assert vad.is_speech(_square_wave(1_000, 512)) is True
    vad.reset()
    assert vad.engine == "silero"
