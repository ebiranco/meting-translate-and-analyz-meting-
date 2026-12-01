"""Adapter contract and registry tests.

Phase 1 has no concrete implementations, so these tests pin down the shape of
the interfaces future adapters must satisfy.
"""

from __future__ import annotations

from collections.abc import AsyncIterator

import pytest

from app.adapters import (
    AdapterAlreadyRegisteredError,
    AdapterDescriptor,
    AdapterNotFoundError,
    AdapterRegistry,
    STTAdapter,
)
from app.domain.models import (
    AdapterKind,
    AudioFrame,
    TranscriptionRequest,
    TranscriptSegment,
)


class DummySTT(STTAdapter):
    async def transcribe(self, request: TranscriptionRequest) -> list[TranscriptSegment]:
        return []

    async def stream(
        self, frames: AsyncIterator[AudioFrame], *, language: str | None = None
    ) -> AsyncIterator[TranscriptSegment]:
        if False:  # pragma: no cover - makes this a valid async generator
            yield TranscriptSegment(
                id="never",
                session_id="never",
                language="en",
                text="",
                start_ms=0,
                end_ms=0,
            )


DESCRIPTOR = AdapterDescriptor(
    id="dummy-stt",
    name="Dummy STT",
    version="0.0.0",
    languages=["en"],
)


def test_interfaces_are_abstract() -> None:
    with pytest.raises(TypeError):
        STTAdapter(DESCRIPTOR)  # type: ignore[abstract]


def test_registry_inventory_and_lookup() -> None:
    registry = AdapterRegistry([DummySTT(DESCRIPTOR)])

    assert registry.inventory().stt == ["dummy-stt"]
    adapter = registry.get(AdapterKind.STT, "dummy-stt")
    assert adapter.descriptor.cpu_capable is True
    assert adapter.is_loaded is False


def test_registry_rejects_duplicates() -> None:
    registry = AdapterRegistry([DummySTT(DESCRIPTOR)])
    with pytest.raises(AdapterAlreadyRegisteredError):
        registry.register(DummySTT(DESCRIPTOR))


def test_registry_missing_adapter() -> None:
    registry = AdapterRegistry()
    with pytest.raises(AdapterNotFoundError):
        registry.get(AdapterKind.TTS, "piper")


async def test_registry_loads_and_unloads() -> None:
    adapter = DummySTT(DESCRIPTOR)
    registry = AdapterRegistry([adapter])

    await registry.load_all()
    assert adapter.is_loaded is True
    await registry.unload_all()
    assert adapter.is_loaded is False
