"""Progress and orchestrator contract tests.

These run without model weights or network access: the orchestrator is a local
deterministic service backed by the temporary SQLite database from conftest.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture()
def client() -> TestClient:
    with TestClient(app) as test_client:
        yield test_client


def test_progress_defaults_and_roundtrip(client: TestClient) -> None:
    initial = client.get("/api/v1/progress")
    assert initial.status_code == 200
    body = initial.json()
    assert 1 <= body["phase"] <= 4
    assert 0 <= body["percentComplete"] <= 100
    assert "updatedAt" in body

    updated = client.put(
        "/api/v1/progress",
        json={"phase": 3, "percentComplete": 65, "summary": "Orchestrator wired up."},
    )
    assert updated.status_code == 200
    assert updated.json()["phase"] == 3
    assert updated.json()["percentComplete"] == 65

    reread = client.get("/api/v1/progress").json()
    assert reread["phase"] == 3
    assert reread["percentComplete"] == 65
    assert reread["summary"] == "Orchestrator wired up."

    reports = client.get("/api/v1/progress/reports?limit=5")
    assert reports.status_code == 200
    entries = reports.json()
    assert entries
    assert entries[0]["phase"] == 3
    assert entries[0]["percentComplete"] == 65


@pytest.mark.parametrize(
    "payload",
    [{"phase": 5}, {"phase": 3, "percentComplete": 140}, {"percentComplete": -1}],
)
def test_progress_rejects_out_of_range(client: TestClient, payload: dict) -> None:
    assert client.put("/api/v1/progress", json=payload).status_code == 422


def test_orchestrator_reports_status(client: TestClient) -> None:
    client.put("/api/v1/progress", json={"phase": 3, "percentComplete": 55})

    response = client.post(
        "/api/v1/orchestrator/chat",
        json={"message": "Give me a progress report"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["intent"] == "status"
    assert "Phase 3 of 4" in body["reply"]
    assert body["progress"]["phase"] == 3
    assert body["progress"]["percentComplete"] == 55


def test_orchestrator_sets_phase_and_percent(client: TestClient) -> None:
    phase = client.post(
        "/api/v1/orchestrator/chat", json={"message": "Set phase to 4"}
    )
    assert phase.json()["intent"] == "set_phase"
    assert phase.json()["progress"]["phase"] == 4

    percent = client.post(
        "/api/v1/orchestrator/chat", json={"message": "Set progress to 80%"}
    )
    assert percent.json()["intent"] == "set_progress"
    assert percent.json()["progress"]["percentComplete"] == 80


def test_orchestrator_changes_tts_voice(client: TestClient) -> None:
    response = client.post(
        "/api/v1/orchestrator/chat",
        json={"message": "Change the TTS voice to en_US-amy-medium"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["intent"] == "set_tts_voice"
    assert body["actions"] == ["tts_voice=en_US-amy-medium"]


def test_orchestrator_is_local_only(client: TestClient) -> None:
    body = client.post("/api/v1/orchestrator/chat", json={"message": "help"}).json()
    assert body["intent"] == "help"
    assert "nothing leaves this machine" in body["reply"]


def test_orchestrator_rejects_empty_message(client: TestClient) -> None:
    response = client.post("/api/v1/orchestrator/chat", json={"message": ""})
    assert response.status_code == 422
