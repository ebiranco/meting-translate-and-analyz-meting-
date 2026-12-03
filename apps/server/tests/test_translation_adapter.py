"""Tests for the offline phrase MT adapter and the cloud fallback wrapper.

No network, no model weights: the cloud client is a fake and the local adapter
is a pure lookup table.
"""

from __future__ import annotations

import logging
from typing import Any

import pytest
from pydantic import ValidationError

from app.adapters.base import AdapterUnavailableError
from app.adapters.translation.local_mt import CloudMtAdapter, LocalMtAdapter
from app.core.config import Settings
from app.domain.models import TranslationRequest


def make_local(**kwargs: Any) -> LocalMtAdapter:
    return LocalMtAdapter(settings=Settings(translation_max_context=3), **kwargs)


def request(
    text: str,
    target: str = "pt",
    source: str = "en",
    *,
    context: list[str] | None = None,
    segment_id: str | None = None,
) -> TranslationRequest:
    return TranslationRequest(
        text=text,
        source_language=source,
        target_language=target,
        context=context or [],
        segment_id=segment_id,
    )


# --- Local adapter ---------------------------------------------------------


async def test_phrase_hit_english_to_portuguese() -> None:
    adapter = make_local()
    result = await adapter.translate(request("Good morning"))

    assert result.translated_text == "Bom dia"
    assert result.engine == "local-mt"
    assert result.source_language == "en"
    assert result.target_language == "pt"
    assert result.source_text == "Good morning"


async def test_phrase_hit_portuguese_to_english() -> None:
    adapter = make_local()
    result = await adapter.translate(request("Bom dia", source="pt", target="en"))

    assert result.translated_text == "Good morning"


@pytest.mark.parametrize(
    ("text", "source", "target", "expected"),
    [
        ("Gracias", "es", "fr", "Merci"),
        ("Danke schön", "de", "it", "Grazie schön"),  # word-level: "schön" is unknown
        ("Thank you!", "en", "de", "Danke!"),
        ("meeting notes", "en", "es", "Notas de la reunión"),
        ("Good morning, team.", "en", "fr", "Bonjour, équipe."),
    ],
)
async def test_phrase_table_round_trips(text: str, source: str, target: str, expected: str) -> None:
    adapter = make_local()
    result = await adapter.translate(request(text, target=target, source=source))
    assert result.translated_text == expected


async def test_unknown_text_passes_through_unchanged() -> None:
    adapter = make_local()
    result = await adapter.translate(request("xyzzy quokka blorp"))

    assert result.translated_text == "xyzzy quokka blorp"


async def test_unsupported_pair_passes_through_unchanged() -> None:
    adapter = make_local()

    japanese = await adapter.translate(request("Hello", source="ja", target="en"))
    assert japanese.translated_text == "Hello"

    unsupported_target = await adapter.translate(request("Hello", source="en", target="ja"))
    assert unsupported_target.translated_text == "Hello"


async def test_same_language_and_blank_text_are_untouched() -> None:
    adapter = make_local()

    same = await adapter.translate(request("Good morning", source="en", target="en"))
    assert same.translated_text == "Good morning"

    blank = await adapter.translate(request("   "))
    assert blank.translated_text == "   "


async def test_auto_source_resolves_to_english_and_region_tags_are_ignored() -> None:
    adapter = make_local()

    auto = await adapter.translate(request("Good morning", source="auto"))
    assert auto.source_language == "en"
    assert auto.translated_text == "Bom dia"

    regional = await adapter.translate(request("Bom dia", source="pt-BR", target="en-US"))
    assert regional.source_language == "pt"
    assert regional.target_language == "en"
    assert regional.translated_text == "Good morning"


async def test_latency_is_recorded() -> None:
    adapter = make_local()
    result = await adapter.translate(request("Good morning"))

    assert result.latency_ms is not None
    assert result.latency_ms >= 0.0


async def test_batch_preserves_order() -> None:
    adapter = make_local()
    requests = [
        request("Good morning", segment_id="a"),
        request("xyzzy", segment_id="b"),
        request("meeting", segment_id="c"),
        request("thank you", segment_id="d"),
    ]

    results = await adapter.translate_batch(requests)

    assert [item.segment_id for item in results] == ["a", "b", "c", "d"]
    assert [item.source_text for item in results] == [
        "Good morning",
        "xyzzy",
        "meeting",
        "thank you",
    ]
    assert [item.translated_text for item in results] == [
        "Bom dia",
        "xyzzy",
        "Reunião",
        "Obrigado",
    ]


async def test_context_never_changes_the_translation() -> None:
    adapter = make_local()
    plain = await adapter.translate(request("Good morning"))
    with_context = await adapter.translate(
        request(
            "Good morning",
            context=["Gracias", "le projet est en retard", "the budget", "xyzzy"],
        )
    )

    assert with_context.translated_text == plain.translated_text == "Bom dia"


async def test_context_hint_uses_only_the_last_window() -> None:
    adapter = LocalMtAdapter(settings=Settings(translation_max_context=2))
    await adapter.translate(
        request(
            "Good morning",
            context=["the project deadlines", "budget and team", "xyzzy"],
        )
    )

    # "project" is dropped with the first item; only the last two are inspected.
    assert adapter.last_context_hint == ["budget", "team"]


async def test_context_hint_is_empty_when_disabled_or_absent() -> None:
    disabled = LocalMtAdapter(settings=Settings(translation_max_context=0))
    await disabled.translate(request("Good morning", context=["the project budget"]))
    assert disabled.last_context_hint == []

    quiet = make_local()
    await quiet.translate(request("Good morning"))
    assert quiet.last_context_hint == []


async def test_translate_fn_overrides_the_table() -> None:
    calls: list[tuple[str, str, str]] = []

    def fake(text: str, source: str, target: str) -> str:
        calls.append((text, source, target))
        return f"[{source}>{target}] {text}"

    adapter = make_local(translate_fn=fake)
    result = await adapter.translate(request("Good morning", source="auto", target="de"))

    assert calls == [("Good morning", "en", "de")]
    assert result.translated_text == "[en>de] Good morning"
    assert result.engine == "local-mt"


async def test_lifecycle_is_idempotent() -> None:
    adapter = make_local()

    await adapter.unload()  # tolerated before load()
    await adapter.load()
    await adapter.load()
    assert adapter.is_loaded is True

    await adapter.unload()
    await adapter.unload()
    assert adapter.is_loaded is False


def test_descriptor_is_local_and_lists_languages() -> None:
    descriptor = make_local().descriptor

    assert descriptor.id == "local-mt"
    assert descriptor.name == "Local phrase MT"
    assert descriptor.location.value == "local"
    assert set(descriptor.languages) >= {"de", "en", "es", "fr", "it", "pt"}


def test_request_model_rejects_empty_text() -> None:
    with pytest.raises(ValidationError):
        TranslationRequest(text="", target_language="pt")


# --- Cloud adapter ---------------------------------------------------------


class FakeResponse:
    def __init__(self, payload: Any = None, status_code: int = 200) -> None:
        self.payload = payload if payload is not None else {"translated_text": "Bom dia"}
        self.status_code = status_code

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def json(self) -> Any:
        return self.payload


class FakeClient:
    """Minimal stand-in for ``httpx.AsyncClient`` used by the adapter."""

    def __init__(self, response: FakeResponse | Exception) -> None:
        self.response = response
        self.calls: list[dict[str, Any]] = []

    async def post(
        self,
        url: str,
        *,
        json: dict[str, Any],
        headers: dict[str, str],
        timeout: float,  # noqa: ASYNC109 - same kwarg name as httpx.AsyncClient.post
    ) -> FakeResponse:
        self.calls.append({"url": url, "json": json, "headers": headers, "timeout": timeout})
        if isinstance(self.response, Exception):
            raise self.response
        return self.response


def make_cloud(
    local: LocalMtAdapter,
    client: FakeClient,
    *,
    base_url: str = "https://mt.example/v1",
    api_key: str = "test-key-not-a-secret",
) -> CloudMtAdapter:
    return CloudMtAdapter(
        local,
        base_url=base_url,
        api_key=api_key,
        client_factory=lambda: client,
    )


async def test_cloud_load_requires_base_url_and_api_key() -> None:
    local = make_local()

    with pytest.raises(AdapterUnavailableError):
        await CloudMtAdapter(local).load()

    with pytest.raises(AdapterUnavailableError):
        await CloudMtAdapter(local, base_url="https://mt.example").load()

    with pytest.raises(AdapterUnavailableError):
        await CloudMtAdapter(local, api_key="k").load()


async def test_cloud_load_succeeds_when_configured() -> None:
    adapter = make_cloud(make_local(), FakeClient(FakeResponse()))

    await adapter.load()
    assert adapter.is_loaded is True
    assert adapter.is_configured is True

    await adapter.unload()
    await adapter.unload()
    assert adapter.is_loaded is False


async def test_cloud_success_uses_fake_client() -> None:
    local = make_local()
    client = FakeClient(FakeResponse({"translated_text": "Bom dia, do the cloud"}))
    adapter = make_cloud(local, client)
    await adapter.load()

    result = await adapter.translate(request("Good morning", segment_id="s1"))

    assert result.translated_text == "Bom dia, do the cloud"
    assert result.engine == "cloud-mt"
    assert result.segment_id == "s1"
    assert result.latency_ms is not None

    assert len(client.calls) == 1
    call = client.calls[0]
    assert call["url"] == "https://mt.example/v1/translate"
    assert call["json"] == {
        "text": "Good morning",
        "source": "en",
        "target": "pt",
        "model": "voxlink-mt",
    }
    assert call["headers"]["Authorization"] == "Bearer test-key-not-a-secret"
    assert call["timeout"] == 20.0


async def test_cloud_batch_is_per_item_and_ordered() -> None:
    local = make_local()
    client = FakeClient(FakeResponse({"translated_text": "cloud"}))
    adapter = make_cloud(local, client)
    await adapter.load()

    results = await adapter.translate_batch(
        [
            request("one", segment_id="a"),
            request("two", segment_id="b"),
        ]
    )

    assert [item.segment_id for item in results] == ["a", "b"]
    assert [item.translated_text for item in results] == ["cloud", "cloud"]
    assert len(client.calls) == 2


@pytest.mark.parametrize(
    "failure",
    [
        RuntimeError("connection reset"),
        FakeResponse({"unexpected": "shape"}),
        FakeResponse({"translated_text": "   "}),
        FakeResponse(status_code=503),
    ],
)
async def test_cloud_failure_falls_back_to_local(failure: Any) -> None:
    local = make_local()
    adapter = make_cloud(local, FakeClient(failure))
    await adapter.load()

    result = await adapter.translate(request("Good morning"))

    assert result.engine == "local-mt-fallback"
    assert result.translated_text == "Bom dia"
    assert result.latency_ms is not None


async def test_cloud_fallback_never_logs_the_api_key(caplog: pytest.LogCaptureFixture) -> None:
    local = make_local()
    adapter = make_cloud(local, FakeClient(RuntimeError("boom")))

    with caplog.at_level(logging.WARNING):
        result = await adapter.translate(request("Good morning"))

    assert result.engine == "local-mt-fallback"
    assert caplog.records, "the fallback must be observable in the logs"
    assert "test-key-not-a-secret" not in caplog.text


async def test_cloud_translates_through_local_when_unconfigured() -> None:
    local = make_local()
    adapter = CloudMtAdapter(local)  # no credentials: load() would fail

    result = await adapter.translate(request("Good morning"))

    assert adapter.is_configured is False
    assert result.engine == "local-mt-fallback"
    assert result.translated_text == "Bom dia"
