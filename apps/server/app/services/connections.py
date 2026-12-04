"""Cloud connection discovery and connectivity probes.

The UI asks "is this capability configured?" and "does this key actually work?".
Both answers must be safe: secrets never leave this module, never reach the
database and never appear in a log line or an HTTP error body.

Mapping of capability -> credential
-----------------------------------
``cloning``     ElevenLabs / OpenAI-compatible voice cloning
``tts``         ElevenLabs / Azure Speech / OpenAI speech
``translation`` DeepL / Google Translate / OpenAI chat

Every probe is a cheap read-only endpoint (``/user``, ``/models``,
``/voices/list``, ``/usage``, ``/languages``). Nothing synthesizes or
translates, so a test costs one request and no tokens.

The httpx client is created through :data:`_client_factory` so tests can swap in
a fake transport without touching the network.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from typing import Any

import httpx

from app.core.config import Settings
from app.domain.models import (
    ConnectionService,
    ConnectionState,
    ConnectionTestAllResponse,
    ConnectionTestRequest,
    ConnectionTestResult,
    utc_now,
)

ClientFactory = Callable[..., httpx.AsyncClient]

_client_factory: ClientFactory = httpx.AsyncClient

ELEVENLABS_BASE = "https://api.elevenlabs.io/v1"
OPENAI_BASE = "https://api.openai.com/v1"
DEEPL_FREE_BASE = "https://api-free.deepl.com/v2"
DEEPL_PRO_BASE = "https://api.deepl.com/v2"
GOOGLE_BASE = "https://translation.googleapis.com/language/translate/v2"

OPENAI_FAMILY = frozenset({"openai", "openai-compatible", "vocalingo", "deepseek"})
AZURE_FAMILY = frozenset({"azure", "azure-tts"})
DEEPL_FAMILY = frozenset({"deepl", "deepl-free"})

_KEY_PATTERN = re.compile(
    r"\b(?:sk|xi)-[A-Za-z0-9_\-]{6,}|\bBearer\s+[A-Za-z0-9_\-.]{6,}",
    re.IGNORECASE,
)


def redact(text: str) -> str:
    """Strip anything that looks like a credential from a user-facing string."""
    return _KEY_PATTERN.sub("[redacted]", text)


# --------------------------------------------------------------------------
# Credential resolution
# --------------------------------------------------------------------------


def provider_credential(settings: Settings, provider: str) -> tuple[str | None, str | None]:
    """Return ``(api_key, extra_requirement)`` for a provider.

    ``extra_requirement`` is a human description of a missing companion value
    (currently only the Azure region).
    """
    normalized = provider.strip().lower()
    if normalized == "elevenlabs":
        return settings.elevenlabs_api_key, None
    if normalized in OPENAI_FAMILY:
        return settings.openai_api_key, None
    if normalized in AZURE_FAMILY:
        if not settings.azure_speech_region:
            return settings.azure_speech_key, "VOXLINK_AZURE_SPEECH_REGION"
        return settings.azure_speech_key, None
    if normalized in DEEPL_FAMILY:
        return settings.deepl_api_key, None
    if normalized == "google":
        return settings.google_translate_api_key, None
    return None, None


def _configured_provider(settings: Settings, service: ConnectionService) -> str:
    if service is ConnectionService.CLONING:
        return settings.cloud_clone_provider
    if service is ConnectionService.TTS:
        return settings.cloud_tts_provider
    return settings.cloud_translation_provider


def connection_state(settings: Settings, service: ConnectionService) -> ConnectionState:
    provider = _configured_provider(settings, service)
    key, missing_extra = provider_credential(settings, provider)
    if missing_extra:
        return ConnectionState(
            service=service,
            configured=False,
            provider=provider,
            detail=f"{missing_extra} is not set.",
        )
    if not key:
        return ConnectionState(
            service=service,
            configured=False,
            provider=provider,
            detail=f"No {provider} API key is configured.",
        )
    return ConnectionState(service=service, configured=True, provider=provider, detail=None)


def connection_states(settings: Settings) -> list[ConnectionState]:
    """State of every cloud capability, in a stable display order."""
    return [connection_state(settings, service) for service in ConnectionService]


# --------------------------------------------------------------------------
# Probe construction
# --------------------------------------------------------------------------


def _probe(
    request: ConnectionTestRequest,
    settings: Settings,
) -> tuple[str, dict[str, Any]] | tuple[None, str]:
    """Build the (url, kwargs) pair for a provider probe, or a failure reason."""
    provider = request.provider.strip().lower()
    stored_key, missing_extra = provider_credential(settings, provider)
    api_key = (request.api_key or "").strip() or stored_key
    base_url = (request.base_url or "").strip().rstrip("/")

    if not api_key:
        if missing_extra:
            return None, f"{missing_extra} is not set."
        return None, f"No {request.provider} API key supplied."

    if provider == "elevenlabs":
        return f"{ELEVENLABS_BASE}/user", {"headers": {"xi-api-key": api_key}}

    if provider in OPENAI_FAMILY:
        return f"{base_url or OPENAI_BASE}/models", {
            "headers": {"Authorization": f"Bearer {api_key}"}
        }

    if provider in AZURE_FAMILY:
        region = settings.azure_speech_region
        if not region:
            return None, "VOXLINK_AZURE_SPEECH_REGION is not set."
        return (
            f"https://{region}.tts.speech.microsoft.com/cognitiveservices/voices/list",
            {"headers": {"Ocp-Apim-Subscription-Key": api_key}},
        )

    if provider in DEEPL_FAMILY:
        base = DEEPL_PRO_BASE if provider == "deepl" else DEEPL_FREE_BASE
        return f"{base}/usage", {"headers": {"Authorization": f"DeepL-Auth-Key {api_key}"}}

    if provider == "google":
        return GOOGLE_BASE, {"params": {"key": api_key, "target": "en"}}

    return None, f"Testing '{request.provider}' is not supported."


def _status_detail(status: int, provider: str) -> str:
    if status in (401, 403):
        return f"{provider} rejected the credential (HTTP {status})."
    if status == 429:
        return f"{provider} is rate limiting this key (HTTP 429)."
    if status >= 500:
        return f"{provider} is having trouble (HTTP {status})."
    return f"{provider} returned HTTP {status}."


async def test_connection(
    request: ConnectionTestRequest,
    settings: Settings,
) -> ConnectionTestResult:
    """Probe one provider. Never raises and never echoes the secret."""
    built = _probe(request, settings)

    if built[0] is None:
        return ConnectionTestResult(
            service=request.service.value,
            provider=request.provider,
            ok=False,
            status=None,
            latency_ms=None,
            detail=redact(str(built[1])),
        )

    url, kwargs = built
    started = time.perf_counter()
    try:
        async with _client_factory(timeout=8.0) as client:
            response = await client.get(url, **kwargs)
        latency_ms = (time.perf_counter() - started) * 1000
        ok = 200 <= response.status_code < 300
        detail = (
            "Connection verified."
            if ok
            else _status_detail(response.status_code, request.provider)
        )
        return ConnectionTestResult(
            service=request.service.value,
            provider=request.provider,
            ok=ok,
            status=response.status_code,
            latency_ms=round(latency_ms, 1),
            detail=redact(detail),
        )
    except httpx.TimeoutException:
        return ConnectionTestResult(
            service=request.service.value,
            provider=request.provider,
            ok=False,
            status=None,
            latency_ms=round((time.perf_counter() - started) * 1000, 1),
            detail=f"{request.provider} did not answer within 8 seconds.",
        )
    except Exception as error:  # noqa: BLE001 - a probe must never crash a route
        return ConnectionTestResult(
            service=request.service.value,
            provider=request.provider,
            ok=False,
            status=None,
            latency_ms=round((time.perf_counter() - started) * 1000, 1),
            detail=redact(f"Request failed: {type(error).__name__}"),
        )


def configured_test_requests(settings: Settings) -> list[ConnectionTestRequest]:
    """One probe per capability that already has a stored credential."""
    requests: list[ConnectionTestRequest] = []
    for service in ConnectionService:
        state = connection_state(settings, service)
        if state.configured and state.provider:
            requests.append(
                ConnectionTestRequest(
                    service=service,
                    provider=state.provider,
                    base_url=settings.cloud_tts_base_url
                    if service is ConnectionService.CLONING
                    else settings.cloud_translation_base_url
                    if service is ConnectionService.TRANSLATION
                    else settings.cloud_tts_base_url,
                )
            )
    return requests


async def test_all(settings: Settings) -> ConnectionTestAllResponse:
    """Probe every configured capability. Unconfigured ones are skipped."""
    results = [
        await test_connection(request, settings)
        for request in configured_test_requests(settings)
    ]
    return ConnectionTestAllResponse(results=results, tested_at=utc_now())


def set_client_factory(factory: ClientFactory) -> None:
    """Swap the httpx client factory. Used by tests; not part of the API."""
    global _client_factory
    _client_factory = factory


__all__ = [
    "connection_state",
    "connection_states",
    "configured_test_requests",
    "provider_credential",
    "redact",
    "set_client_factory",
    "test_all",
    "test_connection",
]
