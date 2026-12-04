"""Cloud connection probes, with a fake httpx transport (no network)."""

from __future__ import annotations

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.domain.models import ConnectionService, ConnectionTestRequest
from app.main import app
from app.services import connections


def make_settings(**overrides: object) -> Settings:
    return Settings(_env_file=None, **overrides)


def mock_client(handler) -> None:
    def factory(**kwargs: object) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.MockTransport(handler), timeout=kwargs.get("timeout")
        )

    connections.set_client_factory(factory)


@pytest.fixture(autouse=True)
def restore_factory():
    original = connections._client_factory
    yield
    connections.set_client_factory(original)


@pytest.mark.asyncio
async def test_elevenlabs_probe_succeeds() -> None:
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["key"] = request.headers.get("xi-api-key")
        return httpx.Response(200, json={"user_id": "u_1"})

    mock_client(handler)
    settings = make_settings(elevenlabs_api_key="xi-test-key")

    result = await connections.test_connection(
        ConnectionTestRequest(service=ConnectionService.CLONING, provider="elevenlabs"),
        settings,
    )

    assert result.ok is True
    assert result.status == 200
    assert result.latency_ms is not None
    assert seen["url"] == "https://api.elevenlabs.io/v1/user"
    assert seen["key"] == "xi-test-key"
    assert "xi-test-key" not in result.detail


@pytest.mark.asyncio
async def test_unauthorized_is_reported_without_the_key() -> None:
    mock_client(lambda request: httpx.Response(401, json={"detail": "bad key"}))
    settings = make_settings(elevenlabs_api_key="xi-secret-key")

    result = await connections.test_connection(
        ConnectionTestRequest(service=ConnectionService.TTS, provider="elevenlabs"),
        settings,
    )

    assert result.ok is False
    assert result.status == 401
    assert "rejected" in result.detail
    assert "xi-secret-key" not in result.detail


@pytest.mark.asyncio
async def test_missing_key_never_hits_the_network() -> None:
    def handler(request: httpx.Request) -> httpx.Response:  # pragma: no cover - must not run
        raise AssertionError("network should not be used without a key")

    mock_client(handler)
    result = await connections.test_connection(
        ConnectionTestRequest(service=ConnectionService.TRANSLATION, provider="deepl"),
        make_settings(),
    )

    assert result.ok is False
    assert "No deepl API key" in result.detail


@pytest.mark.asyncio
async def test_configured_services_are_probed() -> None:
    mock_client(lambda request: httpx.Response(200, json={}))
    settings = make_settings(
        elevenlabs_api_key="xi-test",
        deepl_api_key="deepl-test",
        cloud_translation_provider="deepl",
    )

    response = await connections.test_all(settings)

    assert {result.service for result in response.results} == {"cloning", "tts", "translation"}
    assert all(result.ok for result in response.results)


def test_redaction_strips_credentials() -> None:
    assert "sk-live-1234567890" not in connections.redact("failed with sk-live-1234567890")
    assert "xi-abcdef123" not in connections.redact("key=xi-abcdef123")


def test_connections_route_reports_configured_state() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/connections")
        assert response.status_code == 200
        services = {item["service"] for item in response.json()}
        assert services == {"cloning", "tts", "translation"}


def test_test_all_route_skips_unconfigured_services() -> None:
    with TestClient(app) as client:
        response = client.post("/api/v1/connections/test-all")
        assert response.status_code == 200
        body = response.json()
        assert set(body) == {"results", "testedAt"}
        assert isinstance(body["results"], list)
