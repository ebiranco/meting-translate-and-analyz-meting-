"""Tests for the hybrid TTS adapters (Piper, cloud clone, service).

No real model weights and no network: Piper is driven through an injected
``synth_fn`` and the cloud adapter through an injected streaming client.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from pathlib import Path

import pytest

from app.adapters.base import AdapterUnavailableError, TTSAdapter
from app.adapters.tts.cloud_clone import PCM_CHUNK_BYTES as CLOUD_CHUNK_BYTES
from app.adapters.tts.cloud_clone import CloudCloneAdapter
from app.adapters.tts.piper import PCM_CHUNK_BYTES, PiperAdapter
from app.adapters.tts.service import HybridTtsService
from app.core.config import Settings
from app.domain.models import SpeechRequest

CLOUD_CREDENTIALS = {
    "cloud_tts_base_url": "https://tts.example.invalid",
    "cloud_tts_api_key": "test-key-never-logged",
}


def make_settings(tmp_path: Path, **overrides: object) -> Settings:
    return Settings(
        models_dir=tmp_path / "models",
        data_dir=tmp_path / "data",
        piper_voice="en_US-amy-low",
        **overrides,
    )


class FakeSynth:
    """Synchronous synth_fn(text, voice) -> PCM16 bytes."""

    def __init__(self, audio: bytes) -> None:
        self.audio = audio
        self.calls: list[tuple[str, str]] = []

    def __call__(self, text: str, voice: str) -> bytes:
        self.calls.append((text, voice))
        return self.audio


class FakeCloudClient:
    """Async streaming client used through ``client_factory``."""

    def __init__(self, audio: bytes = b"", error: Exception | None = None) -> None:
        self.audio = audio
        self.error = error
        self.requests: list[SpeechRequest] = []

    async def stream_pcm(self, request: SpeechRequest) -> AsyncIterator[bytes]:
        self.requests.append(request)
        if self.error is not None:
            raise self.error
        yield self.audio


async def collect(adapter: TTSAdapter, request: SpeechRequest) -> bytes:
    return b"".join([chunk async for chunk in adapter.synthesize(request)])


def speech(text: str = "hello", **overrides: object) -> SpeechRequest:
    return SpeechRequest(text=text, **overrides)


async def make_piper(tmp_path: Path, audio: bytes = b"LOCAL") -> PiperAdapter:
    adapter = PiperAdapter(
        settings=make_settings(tmp_path),
        synth_fn=FakeSynth(audio),
        voices_dir=tmp_path / "voices",
    )
    await adapter.load()
    return adapter


async def make_cloud(
    tmp_path: Path, local: TTSAdapter, client: FakeCloudClient | None = None
) -> tuple[CloudCloneAdapter, FakeCloudClient]:
    fake_client = client or FakeCloudClient(audio=b"CLOUD")
    adapter = CloudCloneAdapter(
        settings=make_settings(tmp_path, cloud_tts_voice_id="cloned-default", **CLOUD_CREDENTIALS),
        local=local,
        client_factory=lambda: fake_client,
    )
    await adapter.load()
    return adapter, fake_client


# --- Piper -----------------------------------------------------------------


async def test_piper_streams_pcm_in_bounded_chunks(tmp_path: Path) -> None:
    audio = bytes(range(256)) * 40  # 10_240 bytes -> three chunks
    synth = FakeSynth(audio)
    adapter = PiperAdapter(
        settings=make_settings(tmp_path),
        synth_fn=synth,
        voices_dir=tmp_path / "voices",
    )
    await adapter.load()

    chunks = [chunk async for chunk in adapter.synthesize(speech("hello"))]

    assert chunk_sizes_ok(chunks, PCM_CHUNK_BYTES)
    assert b"".join(chunks) == audio
    assert synth.calls == [("hello", "en_US-amy-low")]


async def test_piper_list_voices_scans_directory_and_keeps_current(tmp_path: Path) -> None:
    voices_dir = tmp_path / "voices"
    voices_dir.mkdir()
    (voices_dir / "en_US-amy-low.onnx").write_bytes(b"")
    (voices_dir / "en_GB-alan-medium.onnx").write_bytes(b"")
    adapter = PiperAdapter(
        settings=make_settings(tmp_path), synth_fn=FakeSynth(b""), voices_dir=voices_dir
    )
    await adapter.load()

    assert await adapter.list_voices() == ["en_GB-alan-medium", "en_US-amy-low"]

    adapter.configure("custom-clone")
    assert "custom-clone" in await adapter.list_voices()
    assert adapter.voice_id == "custom-clone"


async def test_piper_load_raises_without_engine_or_voice(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def unavailable() -> type:
        raise AdapterUnavailableError("pip install piper-tts")

    monkeypatch.setattr(PiperAdapter, "_import_engine", staticmethod(unavailable))
    adapter = PiperAdapter(settings=make_settings(tmp_path), voices_dir=tmp_path / "voices")
    with pytest.raises(AdapterUnavailableError):
        await adapter.load()

    class DummyVoice:
        @staticmethod
        def load(path: str) -> object:  # pragma: no cover - never reached
            return object()

    monkeypatch.setattr(PiperAdapter, "_import_engine", staticmethod(lambda: DummyVoice))
    with pytest.raises(AdapterUnavailableError, match="was not found"):
        await adapter.load()


async def test_lifecycle_is_idempotent_for_all_adapters(tmp_path: Path) -> None:
    local = PiperAdapter(
        settings=make_settings(tmp_path), synth_fn=FakeSynth(b"x"), voices_dir=tmp_path / "v"
    )
    await local.unload()  # safe before load
    await local.load()
    await local.load()
    assert local.is_loaded
    await local.unload()
    await local.unload()
    assert not local.is_loaded

    cloud, _ = await make_cloud(tmp_path, local)
    await cloud.unload()
    await cloud.unload()
    assert not cloud.is_loaded

    service = HybridTtsService(local=local, cloud=cloud)
    await service.unload()
    await service.load()
    await service.unload()
    await service.unload()
    assert not service.is_loaded


# --- Cloud clone -----------------------------------------------------------


async def test_cloud_requires_credentials(tmp_path: Path) -> None:
    settings = make_settings(tmp_path, cloud_tts_base_url=None, cloud_tts_api_key=None)
    adapter = CloudCloneAdapter(settings=settings)
    with pytest.raises(AdapterUnavailableError, match="VOXLINK_CLOUD_TTS"):
        await adapter.load()
    assert adapter.is_loaded is False


async def test_cloud_failure_falls_back_to_local_audio(tmp_path: Path) -> None:
    local = await make_piper(tmp_path, audio=b"LOCAL-AUDIO")
    failing = FakeCloudClient(error=RuntimeError("upstream down"))
    cloud, _ = await make_cloud(tmp_path, local, failing)

    audio = await collect(cloud, speech("hi", mode="cloud-clone"))

    assert audio == b"LOCAL-AUDIO"
    assert failing.requests, "cloud path must be attempted before falling back"


async def test_cloud_streams_audio_when_healthy(tmp_path: Path) -> None:
    local = await make_piper(tmp_path)
    audio = b"\x01\x00" * 3000
    cloud, client = await make_cloud(tmp_path, local, FakeCloudClient(audio=audio))

    chunks = [chunk async for chunk in cloud.synthesize(speech("hi", mode="cloud-clone"))]

    assert chunk_sizes_ok(chunks, CLOUD_CHUNK_BYTES)
    assert b"".join(chunks) == audio
    assert client.requests[0].voice_id == "cloned-default"


# --- Hybrid service --------------------------------------------------------


async def test_apply_overrides_changes_settings_and_next_synthesis(tmp_path: Path) -> None:
    local = await make_piper(tmp_path, audio=b"LOCAL")
    cloud, _ = await make_cloud(tmp_path, local, FakeCloudClient(audio=b"CLOUD"))
    service = HybridTtsService(local=local, cloud=cloud, mode="local", voice="en_US-amy-low")
    await service.load()

    assert await collect(service, speech()) == b"LOCAL"

    applied = service.apply_overrides({"tts_mode": "cloud-clone", "tts_voice": "clone-1"})
    assert applied == ["tts_mode=cloud-clone", "tts_voice=clone-1"]

    current = service.current_settings()
    assert current == {
        "mode": "cloud-clone",
        "voice": "clone-1",
        "loaded": True,
        "cloud_available": True,
    }
    assert await collect(service, speech()) == b"CLOUD"
    assert local.voice_id == "clone-1"
    assert await service.list_voices() == ["clone-1", "cloned-default"]


async def test_service_load_swallows_unconfigured_cloud(tmp_path: Path) -> None:
    local = await make_piper(tmp_path, audio=b"LOCAL")
    cloud = CloudCloneAdapter(
        settings=make_settings(tmp_path, cloud_tts_base_url=None, cloud_tts_api_key=None),
        local=local,
    )
    service = HybridTtsService(local=local, cloud=cloud, mode="cloud-clone")
    await service.load()

    current = service.current_settings()
    assert current["loaded"] is True
    assert current["cloud_available"] is False
    # Selected mode degrades to local when the cloud adapter is not loaded.
    assert await collect(service, speech()) == b"LOCAL"


async def test_service_list_voices_merges_sources(tmp_path: Path) -> None:
    voices_dir = tmp_path / "voices"
    voices_dir.mkdir()
    (voices_dir / "en_US-amy-low.onnx").write_bytes(b"")
    (voices_dir / "de_DE-thorsten-low.onnx").write_bytes(b"")
    local = PiperAdapter(
        settings=make_settings(tmp_path),
        synth_fn=FakeSynth(b""),
        voices_dir=voices_dir,
    )
    await local.load()
    cloud = CloudCloneAdapter(
        settings=make_settings(tmp_path, cloud_tts_voice_id="cloned-voice", **CLOUD_CREDENTIALS),
        local=local,
        client_factory=lambda: FakeCloudClient(),
    )
    service = HybridTtsService(local=local, cloud=cloud)
    await service.load()

    voices = await service.list_voices()

    assert "de_DE-thorsten-low" in voices
    assert "en_US-amy-low" in voices
    assert "cloned-voice" in voices


async def test_service_rejects_unknown_mode(tmp_path: Path) -> None:
    local = await make_piper(tmp_path)
    with pytest.raises(ValueError, match="tts_mode"):
        HybridTtsService(local=local, mode="turbo")
    service = HybridTtsService(local=local)
    with pytest.raises(ValueError, match="tts_mode"):
        service.apply_overrides({"tts_mode": "turbo"})


def chunk_sizes_ok(chunks: list[bytes], limit: int) -> bool:
    return all(0 < len(chunk) <= limit for chunk in chunks)
