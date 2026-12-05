"""Runtime settings bridge.

SQLite is the source of truth for user preferences (``setting_overrides``), but
adapters also keep live state. This service connects the two: when the
orchestrator or the settings API writes a new value, :meth:`apply_from_db`
pushes it into the running TTS service immediately, without a restart.
"""

from __future__ import annotations

import math
from collections.abc import Mapping

from app.adapters.tts.service import HybridTtsService
from app.core.config import Settings
from app.domain.models import ConnectionState, ServiceMode, ServiceModes, SettingsView
from app.services import orchestrator
from app.services.connections import connection_states

SETTING_KEYS = frozenset(
    {
        "tts_mode",
        "tts_voice",
        "stt_mode",
        "translation_mode",
        "cloning_mode",
        "source_language",
        "target_language",
        "mix_my_translated",
        "mix_my_original",
        "mix_their_cloned",
        "mix_their_original",
    }
)


class RuntimeSettings:
    """Holds the live adapter state derived from persisted overrides."""

    def __init__(
        self,
        settings: Settings,
        tts: HybridTtsService | None = None,
        translator_engine: str = "local-mt",
    ) -> None:
        self.settings = settings
        self.tts = tts
        self.translator_engine = translator_engine
        self._overrides: dict[str, str] = {}

    # -- reads ---------------------------------------------------------
    def overrides(self) -> dict[str, str]:
        return dict(self._overrides)

    def tts_mode(self) -> str:
        if self.tts is not None:
            return str(self.tts.current_settings().get("mode") or self.settings.tts_mode)
        return self._overrides.get("tts_mode", self.settings.tts_mode)

    def tts_voice(self) -> str:
        if self.tts is not None:
            return str(self.tts.current_settings().get("voice") or self.settings.piper_voice)
        return self._overrides.get("tts_voice", self.settings.piper_voice)

    def view(self) -> SettingsView:
        loaded = bool(self.tts.is_loaded) if self.tts is not None else False
        overrides = self._overrides
        return SettingsView(
            tts_mode=self.tts_mode(),
            tts_voice=self.tts_voice(),
            tts_loaded=loaded,
            translator_engine=self.translator_engine,
            overrides=self.overrides(),
            source_language=overrides.get("source_language", "auto"),
            target_language=overrides.get("target_language", "en"),
            mix_my_translated=_parse_mix(overrides.get("mix_my_translated"), 1.0),
            mix_my_original=_parse_mix(overrides.get("mix_my_original"), 0.2),
            mix_their_cloned=_parse_mix(overrides.get("mix_their_cloned"), 1.0),
            mix_their_original=_parse_mix(overrides.get("mix_their_original"), 0.2),
            modes=self.modes(),
            connections=self.connections(),
        )

    def modes(self) -> ServiceModes:
        """Current local/cloud selection, with local as the safe default."""
        overrides = self._overrides

        def pick(key: str) -> ServiceMode:
            return ServiceMode.CLOUD if overrides.get(key) == "cloud" else ServiceMode.LOCAL

        tts_override = overrides.get("tts_mode", self.tts_mode())
        tts_mode = ServiceMode.CLOUD if tts_override == "cloud-clone" else ServiceMode.LOCAL
        return ServiceModes(
            stt=pick("stt_mode"),
            translation=pick("translation_mode"),
            tts=tts_mode,
            cloning=pick("cloning_mode"),
        )

    def connections(self) -> list[ConnectionState]:
        return connection_states(self.settings)

    # -- writes --------------------------------------------------------
    def apply_from_db(self) -> list[str]:
        """Read overrides from SQLite and push them into live adapters."""
        return self.apply(orchestrator.get_overrides())

    def apply(self, overrides: Mapping[str, str]) -> list[str]:
        self._overrides = {key: value for key, value in overrides.items() if value}
        if self.tts is None:
            return []
        return self.tts.apply_overrides(self._overrides)


def _parse_mix(value: str | None, default: float) -> float:
    """Parse a persisted mix override, falling back to ``default`` when invalid.

    Mix values live in overrides only; the TTS adapter ignores unknown keys, so
    they never need to reach ``apply_overrides``. A value outside 0-1 is treated
    as corrupt and replaced with the default.
    """
    if value is None:
        return default
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(parsed) or parsed < 0.0 or parsed > 1.0:
        return default
    return parsed


__all__ = ["RuntimeSettings", "SETTING_KEYS"]
