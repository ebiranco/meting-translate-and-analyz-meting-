"""Hybrid TTS service: local Piper by default, cloud cloning on request.

The service is the single :class:`TTSAdapter` the rest of the app registers for
TTS. It owns the mode switch so a settings change takes effect on the next
``synthesize`` call without restarting the process.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Mapping

from app.adapters.base import AdapterDescriptor, AdapterUnavailableError, TTSAdapter
from app.domain.models import ProviderLocation, SpeechRequest

MODES = ("local", "cloud-clone")


class HybridTtsService(TTSAdapter):
    """Route synthesis to cloud cloning or local Piper based on the active mode."""

    def __init__(
        self,
        local: TTSAdapter,
        cloud: TTSAdapter | None = None,
        mode: str = "local",
        voice: str | None = None,
    ) -> None:
        super().__init__(
            AdapterDescriptor(
                id="hybrid",
                name="Hybrid TTS",
                location=ProviderLocation.HYBRID,
            )
        )
        self._local = local
        self._cloud = cloud
        self._mode = self._normalise_mode(mode)
        self._voice = voice
        if voice:
            self._configure_local(voice)

    # --- Mode / settings ---------------------------------------------------

    def apply_overrides(self, overrides: Mapping[str, str]) -> list[str]:
        """Apply ``tts_mode`` / ``tts_voice`` overrides without a restart.

        Returns the applied pairs, e.g. ``["tts_mode=cloud-clone"]``. Unknown
        keys are ignored; an invalid mode raises :class:`ValueError`.
        """
        applied: list[str] = []
        if "tts_mode" in overrides:
            mode = self._normalise_mode(overrides["tts_mode"])
            self._mode = mode
            applied.append(f"tts_mode={mode}")
        if "tts_voice" in overrides:
            voice = overrides["tts_voice"].strip()
            if not voice:
                raise ValueError("tts_voice must not be empty")
            self._voice = voice
            self._configure_local(voice)
            applied.append(f"tts_voice={voice}")
        return applied

    def current_settings(self) -> dict[str, object]:
        """Effective TTS settings, safe to expose through the settings API."""
        return {
            "mode": self._mode,
            "voice": self._voice,
            "loaded": self.is_loaded,
            "cloud_available": self._cloud is not None and self._cloud.is_loaded,
        }

    @property
    def mode(self) -> str:
        return self._mode

    @property
    def voice(self) -> str | None:
        return self._voice

    # --- Lifecycle ---------------------------------------------------------

    async def load(self) -> None:
        """Load local Piper, then try the cloud adapter without failing startup."""
        if self.is_loaded:
            return
        await self._local.load()
        if self._cloud is not None:
            try:
                await self._cloud.load()
            except AdapterUnavailableError:
                pass
        await super().load()

    async def unload(self) -> None:
        """Unload both backends. Safe before ``load()`` and safe to call twice."""
        try:
            if self._cloud is not None:
                await self._cloud.unload()
        finally:
            try:
                await self._local.unload()
            finally:
                await super().unload()

    # --- TTSAdapter --------------------------------------------------------

    async def list_voices(self) -> list[str]:
        """Merge local voices with cloud/cloned voices."""
        voices: set[str] = set()
        try:
            voices.update(await self._local.list_voices())
        except AdapterUnavailableError:
            pass
        if self._cloud is not None:
            try:
                voices.update(await self._cloud.list_voices())
            except AdapterUnavailableError:
                pass
        if self._voice:
            voices.add(self._voice)
        return sorted(voices)

    async def synthesize(self, request: SpeechRequest) -> AsyncIterator[bytes]:
        """Use cloud cloning when selected and available, otherwise local."""
        target = self._select_backend()
        async for chunk in target.synthesize(request):
            yield chunk

    # --- Internals ---------------------------------------------------------

    def _select_backend(self) -> TTSAdapter:
        if self._mode == "cloud-clone" and self._cloud is not None and self._cloud.is_loaded:
            return self._cloud
        return self._local

    @staticmethod
    def _normalise_mode(mode: str) -> str:
        value = (mode or "").strip()
        if value not in MODES:
            raise ValueError(f"tts_mode must be one of {MODES}, got {mode!r}")
        return value

    def _configure_local(self, voice: str) -> None:
        configure = getattr(self._local, "configure", None)
        if callable(configure):
            configure(voice)


__all__ = ["HybridTtsService", "MODES"]
