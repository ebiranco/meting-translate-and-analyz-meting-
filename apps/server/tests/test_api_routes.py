"""API-level tests for settings hot-reload, devices and the session lifecycle."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture()
def client() -> TestClient:
    with TestClient(app) as test_client:
        yield test_client
        # Leave the shared temporary database in its default state.
        test_client.put("/api/v1/settings/tts_mode", json={"value": "local"})


def test_settings_hot_reload_tts_mode(client: TestClient) -> None:
    initial = client.get("/api/v1/settings")
    assert initial.status_code == 200
    assert set(initial.json()) >= {"ttsMode", "ttsVoice", "ttsLoaded", "translatorEngine"}

    updated = client.put("/api/v1/settings/tts_mode", json={"value": "cloud-clone"})
    assert updated.status_code == 200
    assert updated.json()["ttsMode"] == "cloud-clone"

    # The live adapter, not just the database row, reports the new mode.
    assert client.get("/api/v1/settings").json()["ttsMode"] == "cloud-clone"


def test_settings_reject_unknown_keys_and_modes(client: TestClient) -> None:
    assert client.put("/api/v1/settings/unknown", json={"value": "x"}).status_code == 400
    assert (
        client.put("/api/v1/settings/tts_mode", json={"value": "gpu"}).status_code == 400
    )


def test_orchestrator_voice_updates_live_adapter(client: TestClient) -> None:
    body = client.post(
        "/api/v1/orchestrator/chat",
        json={"message": "Change the TTS voice to en_US-amy-medium"},
    ).json()
    assert body["intent"] == "set_tts_voice"

    settings = client.get("/api/v1/settings").json()
    assert settings["ttsVoice"] == "en_US-amy-medium"
    assert settings["overrides"]["tts_voice"] == "en_US-amy-medium"


def test_audio_devices_contract(client: TestClient) -> None:
    body = client.get("/api/v1/audio/devices").json()
    assert set(body) >= {"inputs", "outputs", "loopback", "available", "detail"}
    assert isinstance(body["inputs"], list)


def test_voicemeeter_status_contract(client: TestClient) -> None:
    body = client.get("/api/v1/audio/voicemeeter").json()
    assert set(body) >= {
        "detected",
        "driver",
        "devices",
        "sampleRate",
        "sampleRateLocked",
        "targetSampleRate",
        "handsFreeDisabled",
        "handsFreeDevices",
        "detail",
    }
    assert body["targetSampleRate"] == 48_000
    assert isinstance(body["devices"], list)


def test_session_bilingual_lifecycle(client: TestClient) -> None:
    created = client.post(
        "/api/v1/sessions",
        json={"title": "API lifecycle", "sourceLanguage": "en", "targetLanguage": "pt-BR"},
    )
    assert created.status_code == 201
    session_id = created.json()["id"]

    segment = client.post(
        f"/api/v1/sessions/{session_id}/segments",
        json={"text": "Good morning everyone", "language": "en", "speaker": "Ana"},
    )
    assert segment.status_code == 200
    pair = segment.json()
    assert pair["sourceText"] == "Good morning everyone"
    # The adapter normalises regional tags to the primary subtag it supports;
    # the session itself keeps the requested BCP-47 tag.
    assert pair["targetLanguage"] == "pt"
    assert pair["translatedText"]

    detail = client.get(f"/api/v1/sessions/{session_id}").json()
    assert detail["session"]["id"] == session_id
    assert len(detail["pairs"]) == 1

    report = client.post(f"/api/v1/sessions/{session_id}/report")
    assert report.status_code == 200
    assert report.json()["sessionId"] == session_id

    export = client.get(f"/api/v1/sessions/{session_id}/export")
    assert export.status_code == 200
    assert "Bilingual Transcript" in export.json()["markdown"]

    ended = client.post(f"/api/v1/sessions/{session_id}/end")
    assert ended.status_code == 200
    assert ended.json()["status"] == "completed"

    assert client.delete(f"/api/v1/sessions/{session_id}").status_code == 204
    assert client.get(f"/api/v1/sessions/{session_id}").status_code == 404
