"""Health endpoint contract tests."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture()
def client() -> TestClient:
    with TestClient(app) as test_client:
        yield test_client


@pytest.mark.parametrize("path", ["/api/v1/health", "/health"])
def test_health_reports_ok(client: TestClient, path: str) -> None:
    response = client.get(path)
    assert response.status_code == 200

    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "voxlink-server"
    assert body["device"] == "cpu"
    assert body["environment"] in {"development", "test", "production"}
    assert body["adapters"] == {"stt": [], "translation": [], "tts": [], "audio_router": []}
    assert {check["name"] for check in body["checks"]} == {"adapters", "storage"}


def test_root_exposes_service_metadata(client: TestClient) -> None:
    response = client.get("/")
    assert response.status_code == 200
    assert response.json()["docs"] == "/docs"


def test_openapi_is_available(client: TestClient) -> None:
    response = client.get("/openapi.json")
    assert response.status_code == 200
    schema = response.json()
    assert "/api/v1/health" in schema["paths"]
