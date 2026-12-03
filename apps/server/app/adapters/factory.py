"""Adapter factory.

Concrete engines are constructed here, never in routes or services. Every
adapter is optional: a missing engine or model is recorded and the app keeps
starting. This keeps the CPU-only desktop app usable while a heavy dependency
is still installing.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from app.adapters.base import AdapterUnavailableError, BaseAdapter
from app.core.config import Settings


@dataclass
class AdapterBundle:
    """Adapters built for one application instance."""

    adapters: list[BaseAdapter] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    tts: object | None = None
    audio: object | None = None

    def add(self, adapter: BaseAdapter) -> None:
        self.adapters.append(adapter)


def _build(bundle: AdapterBundle, label: str, factory) -> object | None:
    try:
        adapter = factory()
    except (ImportError, AdapterUnavailableError) as exc:
        bundle.errors.append(f"{label}: {exc}")
        return None
    except Exception as exc:  # noqa: BLE001 - startup must never die on one adapter
        bundle.errors.append(f"{label}: {type(exc).__name__}: {exc}")
        return None
    if adapter is not None:
        bundle.add(adapter)
    return adapter


def build_adapters(settings: Settings) -> AdapterBundle:
    """Construct every adapter, tolerating missing optional engines."""
    bundle = AdapterBundle()

    from app.adapters.audio.wasapi import WasapiAudioRouter

    bundle.audio = _build(bundle, "wasapi", lambda: WasapiAudioRouter(settings))

    from app.adapters.stt.faster_whisper import FasterWhisperAdapter

    _build(bundle, "faster-whisper", lambda: FasterWhisperAdapter(settings))

    from app.adapters.translation.local_mt import CloudMtAdapter, LocalMtAdapter

    local_mt = _build(bundle, "local-mt", lambda: LocalMtAdapter(settings))
    if isinstance(local_mt, LocalMtAdapter):
        _build(
            bundle,
            "cloud-mt",
            lambda: CloudMtAdapter(
                local_mt,
                base_url=settings.cloud_translation_base_url,
                api_key=settings.cloud_translation_api_key,
                model=settings.cloud_translation_model,
            ),
        )

    from app.adapters.tts.cloud_clone import CloudCloneAdapter
    from app.adapters.tts.piper import PiperAdapter
    from app.adapters.tts.service import HybridTtsService

    local_tts = _build(bundle, "piper", lambda: PiperAdapter(settings))
    if isinstance(local_tts, PiperAdapter):
        cloud = CloudCloneAdapter(settings, local=local_tts)
        service = HybridTtsService(
            local_tts,
            cloud=cloud,
            mode=settings.tts_mode,
            voice=settings.piper_voice,
        )
        bundle.tts = _build(bundle, "hybrid-tts", lambda: service)

    return bundle
