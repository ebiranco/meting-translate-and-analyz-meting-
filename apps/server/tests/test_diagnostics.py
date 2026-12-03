"""Standalone diagnostics endpoints with injected fakes.

No model weights, no PortAudio and no network: the STT adapter is a stub and
the app is built with a temporary database.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.adapters.base import AdapterDescriptor, STTAdapter
from app.adapters.registry import AdapterRegistry
from app.core.config import Settings
from app.domain.models import (
    AudioFrame,
    ProviderLocation,
    TranscriptionRequest,
    TranscriptSegment,
)
from app.main import create_app

_FAKE_DESCRIPTOR = AdapterDescriptor(
    id="fake-stt",
    name="Fake STT",
    location=ProviderLocation.LOCAL,
)


class FakeSttAdapter(STTAdapter):
    def __init__(self) -> None:
        super().__init__(_FAKE_DESCRIPTOR)
        self.sample_rates: list[int] = []

    async def transcribe(self, request: TranscriptionRequest) -> list[TranscriptSegment]:
        self.sample_rates.extend(frame.sample_rate for frame in request.frames)
        pcm = b"".join(frame.data for frame in request.frames)
        return [
            TranscriptSegment(
                id=str(uuid4()),
                session_id="diagnostics",
                language="en",
                text=f"diagnostic phrase ({len(pcm)} bytes)",
                start_ms=0,
                end_ms=1000,
            )
        ]

    async def stream(
        self, frames: AsyncIterator[AudioFrame], *, language: str | None = None
    ) -> AsyncIterator[TranscriptSegment]:
        async for _frame in frames:
            continue
        if False:  # pragma: no cover - keeps the method an async generator
            yield TranscriptSegment(
                id="unused",
                session_id="diagnostics",
                language=language or "en",
                text="",
                start_ms=0,
                end_ms=0,
            )


@pytest.fixture()
def fake_stt() -> FakeSttAdapter:
    return FakeSttAdapter()


@pytest.fixture()
def client(tmp_path: Path, fake_stt: FakeSttAdapter) -> TestClient:
    settings = Settings(
        _env_file=None,
        environment="test",
        data_dir=tmp_path,
        models_dir=tmp_path,
        database_url=f"sqlite:///{(tmp_path / 'diagnostics.db').as_posix()}",
        preload_models=False,
    )
    app = create_app(settings)
    with TestClient(app) as test_client:
        # Replace whatever the factory registered so the diagnostics route only
        # sees the deterministic fake.
        test_client.app.state.adapters = AdapterRegistry([fake_stt])
        yield test_client


def test_diagnostics_status_reports_component_availability(
    client: TestClient,
) -> None:
    body = client.get("/api/v1/diagnostics").json()

    assert body["sttAvailable"] is True
    assert body["sttAdapter"] == "fake-stt"
    assert body["sttLoaded"] is False
    assert body["ttsAvailable"] is False
    assert body["audioAvailable"] is False


def test_diagnostics_stt_transcribes_pcm16_and_reports_timing(
    client: TestClient,
    fake_stt: FakeSttAdapter,
) -> None:
    pcm = b"\x00\x00" * 16_000  # one second of silence at 16 kHz

    response = client.post(
        "/api/v1/diagnostics/stt?sampleRate=16000&language=en",
        content=pcm,
        headers={"Content-Type": "audio/L16"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["adapter"] == "fake-stt"
    assert body["language"] == "en"
    assert body["durationMs"] == 1000
    assert body["segmentCount"] == 1
    assert "diagnostic phrase" in body["text"]
    assert body["latencyMs"] >= 0
    assert fake_stt.sample_rates == [16_000]
    assert fake_stt.is_loaded is True


def test_diagnostics_stt_accepts_a_non_default_sample_rate(
    client: TestClient,
    fake_stt: FakeSttAdapter,
) -> None:
    pcm = b"\x00\x00" * 24_000  # half a second at 48 kHz

    response = client.post(
        "/api/v1/diagnostics/stt?sampleRate=48000",
        content=pcm,
        headers={"Content-Type": "audio/L16"},
    )

    assert response.status_code == 200
    assert response.json()["durationMs"] == 500
    assert fake_stt.sample_rates == [48_000]


def test_diagnostics_stt_rejects_empty_audio(client: TestClient) -> None:
    response = client.post(
        "/api/v1/diagnostics/stt?sampleRate=16000",
        content=b"",
        headers={"Content-Type": "audio/L16"},
    )

    assert response.status_code == 400


def test_diagnostics_stt_trims_an_odd_byte(client: TestClient) -> None:
    response = client.post(
        "/api/v1/diagnostics/stt?sampleRate=16000",
        content=b"\x00\x00\x00",
        headers={"Content-Type": "audio/L16"},
    )

    assert response.status_code == 200
    assert response.json()["durationMs"] == 0
