"""Local Piper text-to-speech adapter.

Piper is the offline default and must always work without network access. The
heavy runtime (``piper-tts`` and ONNX Runtime) is imported lazily inside
:meth:`PiperAdapter.load`, never at module import time.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Callable
from pathlib import Path

from app.adapters.base import AdapterDescriptor, AdapterUnavailableError, TTSAdapter
from app.core.config import Settings, get_settings
from app.domain.models import ProviderLocation, SpeechRequest

PCM_CHUNK_BYTES = 4096

_INSTALL_HINT = (
    "Piper is not installed or not importable. Install the CPU build with "
    "`pip install piper-tts` (Python 3.11/3.12 recommended) and place a voice "
    "(<voice>.onnx plus <voice>.onnx.json) in the Piper voices directory, or set "
    "VOXLINK_PIPER_MODEL_PATH. See docs/HARDWARE.md for the CPU budget."
)


class PiperAdapter(TTSAdapter):
    """Stream PCM16 from a local Piper voice.

    ``synth_fn(text, voice) -> bytes`` can be injected for tests and for
    alternative offline engines; when supplied, no Piper import happens and no
    voice file has to exist.
    """

    def __init__(
        self,
        settings: Settings | None = None,
        synth_fn: Callable[[str, str], bytes] | None = None,
        voices_dir: str | Path | None = None,
    ) -> None:
        super().__init__(
            AdapterDescriptor(
                id="piper",
                name="Piper (local)",
                location=ProviderLocation.LOCAL,
            )
        )
        self._settings = settings if settings is not None else get_settings()
        self._synth_fn = synth_fn
        if voices_dir is not None:
            self._voices_dir = Path(voices_dir)
        else:
            self._voices_dir = Path(self._settings.models_dir) / "piper"
        self._voice_id = self._settings.piper_voice
        self._engine_class: type | None = None
        self._engine_voice: object | None = None
        self._engine_voice_path: Path | None = None

    # --- Configuration -----------------------------------------------------

    @property
    def voice_id(self) -> str:
        """Currently selected voice, used when a request omits ``voice_id``."""
        return self._voice_id

    @property
    def voices_dir(self) -> Path:
        return self._voices_dir

    def configure(self, voice_id: str) -> None:
        """Select the voice used by subsequent synthesis.

        Safe to call before or after :meth:`load`; an already loaded engine
        voice is dropped and reloaded on the next synthesis.
        """
        voice_id = (voice_id or "").strip()
        if not voice_id:
            raise ValueError("voice_id must not be empty")
        self._voice_id = voice_id
        self._engine_voice = None
        self._engine_voice_path = None

    # --- Lifecycle ---------------------------------------------------------

    async def load(self) -> None:
        """Validate availability. Idempotent."""
        if self.is_loaded:
            return
        if self._synth_fn is not None:
            await super().load()
            return
        self._engine_class = await asyncio.to_thread(self._import_engine)
        path = self._resolve_voice_path()
        if not path.is_file():
            raise AdapterUnavailableError(
                f"Piper voice {self._voice_id!r} was not found at {path}. "
                "Download a low/medium voice from "
                "https://huggingface.co/rhasspy/piper-voices or set "
                "VOXLINK_PIPER_MODEL_PATH."
            )
        self._engine_voice = await asyncio.to_thread(self._load_engine_voice, path)
        self._engine_voice_path = path
        await super().load()

    async def unload(self) -> None:
        """Release the voice. Safe before ``load()`` and safe to call twice."""
        try:
            self._engine_voice = None
            self._engine_voice_path = None
            self._engine_class = None
        finally:
            await super().unload()

    # --- TTSAdapter --------------------------------------------------------

    async def list_voices(self) -> list[str]:
        """Scan the voices directory and always include the configured voice."""
        discovered = await asyncio.to_thread(self._scan_voices)
        voices = set(discovered)
        if self._voice_id:
            voices.add(self._voice_id)
        return sorted(voices)

    async def synthesize(self, request: SpeechRequest) -> AsyncIterator[bytes]:
        """Yield PCM16 LE chunks of at most ``PCM_CHUNK_BYTES`` bytes."""
        if not self.is_loaded:
            raise RuntimeError("PiperAdapter is not loaded; call await load() first")
        voice = request.voice_id or self._voice_id
        pcm = await asyncio.to_thread(self._synthesize_sync, request.text, voice)
        for start in range(0, len(pcm), PCM_CHUNK_BYTES):
            yield pcm[start : start + PCM_CHUNK_BYTES]

    # --- Internals ---------------------------------------------------------

    @staticmethod
    def _import_engine() -> type:
        try:
            from piper import PiperVoice
        except ImportError as exc:  # pragma: no cover - depends on the environment
            raise AdapterUnavailableError(_INSTALL_HINT) from exc
        return PiperVoice

    def _load_engine_voice(self, path: Path) -> object:
        if self._engine_class is None:  # pragma: no cover - defensive
            raise AdapterUnavailableError(_INSTALL_HINT)
        return self._engine_class.load(str(path))

    def _resolve_voice_path(self, voice_id: str | None = None) -> Path:
        voice = voice_id or self._voice_id
        model_path = self._settings.piper_model_path
        if model_path is not None and voice == self._settings.piper_voice:
            return Path(model_path)
        return self._voices_dir / f"{voice}.onnx"

    def _scan_voices(self) -> list[str]:
        if not self._voices_dir.is_dir():
            return []
        return sorted({path.stem for path in self._voices_dir.glob("*.onnx") if path.is_file()})

    def _synthesize_sync(self, text: str, voice: str) -> bytes:
        if self._synth_fn is not None:
            audio = self._synth_fn(text, voice)
        else:
            engine_voice = self._voice_for(voice)
            audio = b"".join(chunk.audio_int16_bytes for chunk in engine_voice.synthesize(text))
        if not isinstance(audio, (bytes, bytearray)):
            raise TypeError("Piper synthesis must return bytes of PCM16 audio")
        return bytes(audio)

    def _voice_for(self, voice: str) -> object:
        path = self._resolve_voice_path(voice)
        if self._engine_voice is None or self._engine_voice_path != path:
            self._engine_voice = self._load_engine_voice(path)
            self._engine_voice_path = path
        return self._engine_voice
