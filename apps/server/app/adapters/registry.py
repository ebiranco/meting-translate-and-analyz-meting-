"""Adapter registry.

The registry is the only place that knows which concrete adapters exist. It is
populated during application startup; in Phase 1 the inventory is empty.
"""

from __future__ import annotations

from collections.abc import Iterable

from app.adapters.base import AudioRouter, STTAdapter, TranslationAdapter, TTSAdapter
from app.domain.models import AdapterInventory, AdapterKind

_AdapterT = STTAdapter | TranslationAdapter | TTSAdapter | AudioRouter


class AdapterAlreadyRegisteredError(ValueError):
    """Raised when two adapters share the same kind/id pair."""


class AdapterNotFoundError(LookupError):
    """Raised when a requested adapter is not registered."""


class AdapterRegistry:
    """In-memory registry keyed by adapter kind and id."""

    def __init__(self, adapters: Iterable[_AdapterT] | None = None) -> None:
        self._by_kind: dict[AdapterKind, dict[str, _AdapterT]] = {kind: {} for kind in AdapterKind}
        for adapter in adapters or ():
            self.register(adapter)

    def register(self, adapter: _AdapterT) -> None:
        bucket = self._by_kind[adapter.kind]
        adapter_id = adapter.descriptor.id
        if adapter_id in bucket:
            raise AdapterAlreadyRegisteredError(
                f"adapter {adapter.kind.value}/{adapter_id} is already registered"
            )
        bucket[adapter_id] = adapter

    def get(self, kind: AdapterKind, adapter_id: str) -> _AdapterT:
        try:
            return self._by_kind[kind][adapter_id]
        except KeyError as exc:
            raise AdapterNotFoundError(
                f"adapter {kind.value}/{adapter_id} is not registered"
            ) from exc

    def of_kind(self, kind: AdapterKind) -> list[_AdapterT]:
        return list(self._by_kind[kind].values())

    def inventory(self) -> AdapterInventory:
        return AdapterInventory(
            stt=sorted(self._by_kind[AdapterKind.STT]),
            translation=sorted(self._by_kind[AdapterKind.TRANSLATION]),
            tts=sorted(self._by_kind[AdapterKind.TTS]),
            audio_router=sorted(self._by_kind[AdapterKind.AUDIO_ROUTER]),
        )

    async def load_all(self) -> None:
        for bucket in self._by_kind.values():
            for adapter in bucket.values():
                await adapter.load()

    async def unload_all(self) -> None:
        for bucket in self._by_kind.values():
            for adapter in bucket.values():
                await adapter.unload()
