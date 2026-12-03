"""Voice activity detection with a pure-Python fallback.

The preferred engine is Silero VAD running on CPU through ONNX Runtime. Model
weights are never bundled and never downloaded at runtime: when ONNX Runtime or
the model file is missing, the detector degrades to a cheap RMS energy gate so
the pipeline keeps working without a multi-hundred-megabyte download.

Frames are PCM16 little-endian, mono, 16 kHz, 20-100 ms (320-1600 samples).
The energy fallback deliberately uses only ``array``/``struct``/``math`` from the
standard library so it stays cheap on the target hardware and never imports
NumPy on the hot path. NumPy is imported lazily, and only when a Silero ONNX
session is actually created.
"""

from __future__ import annotations

import math
import sys
from array import array
from collections.abc import Callable
from pathlib import Path
from typing import Any

from app.core.config import Settings
from app.domain.models import AudioFrame

#: Silero expects fixed 512-sample windows when fed raw PCM.
SILERO_WINDOW = 512
#: Silero's own sample rate contract; the pipeline resamples upstream.
SILERO_SAMPLE_RATE = 16_000
#: Default probability/RMS threshold when no settings object is supplied.
DEFAULT_THRESHOLD = 0.5

SessionFactory = Callable[..., Any]


class SileroVad:
    """Frame-level speech detector: Silero ONNX when available, else RMS energy."""

    def __init__(
        self,
        settings: Settings | None = None,
        model_path: str | Path | None = None,
        session_factory: SessionFactory | None = None,
    ) -> None:
        self._settings = settings
        self._model_path = Path(model_path) if model_path is not None else None
        self._session_factory = session_factory
        self._session: Any | None = None
        self._engine = "energy"
        self._available = False
        self._loaded = False
        self._threshold = self._configured_threshold()
        self._state: Any | None = None
        self._pending: list[float] = []

    # --- properties --------------------------------------------------------

    @property
    def engine(self) -> str:
        """``"silero"`` when the ONNX model loaded, otherwise ``"energy"``."""
        if not self._loaded:
            self.load()
        return self._engine

    @property
    def available(self) -> bool:
        """Always True: the energy fallback works without any model file."""
        if not self._loaded:
            self.load()
        return self._available

    @property
    def threshold(self) -> float:
        return self._threshold

    # --- lifecycle ---------------------------------------------------------

    def load(self) -> None:
        """Attach Silero or fall back to energy gating. Never raises."""
        if self._loaded:
            return
        self._threshold = self._configured_threshold()
        try:
            self._load_silero()
        except Exception:  # missing runtime, bad model, corrupt file: degrade only
            self._session = None
            self._state = None
            self._pending.clear()
            self._engine = "energy"
        self._available = True
        self._loaded = True

    def reset(self) -> None:
        """Drop recurrent Silero state and any partially buffered window."""
        self._state = None
        self._pending.clear()

    def unload(self) -> None:
        """Release the ONNX session; the next ``is_speech`` reloads lazily."""
        self._session = None
        self._state = None
        self._pending.clear()
        self._engine = "energy"
        self._loaded = False

    # --- inference ---------------------------------------------------------

    def is_speech(self, frame: bytes | bytearray | memoryview | AudioFrame) -> bool:
        """Return True when the frame contains speech (PCM16 mono, 16 kHz)."""
        if not self._loaded:
            self.load()
        samples = self._decode(self._frame_bytes(frame))
        if not samples:
            return False
        if self._engine == "silero" and self._session is not None:
            try:
                return self._silero_is_speech(samples)
            except Exception:
                # A corrupt session must not take down the live pipeline.
                self._session = None
                self._state = None
                self._engine = "energy"
        return self._energy_is_speech(samples)

    # --- helpers -----------------------------------------------------------

    def _configured_threshold(self) -> float:
        raw = getattr(self._settings, "vad_threshold", None)
        if raw is None:
            return DEFAULT_THRESHOLD
        try:
            value = float(raw)
        except (TypeError, ValueError):
            return DEFAULT_THRESHOLD
        return min(max(value, 0.0), 1.0)

    def _load_silero(self) -> None:
        path = self._model_path or (self._settings.vad_model_path if self._settings else None)
        if self._session_factory is None and path is None:
            return
        if self._session_factory is not None:
            self._session = self._call_session_factory(path)
        else:
            import onnxruntime as ort  # noqa: PLC0415 - heavy, lazy by design

            self._session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
        self._state = None
        self._pending.clear()
        self._engine = "silero"

    def _call_session_factory(self, path: str | Path | None) -> Any:
        factory = self._session_factory
        assert factory is not None
        if path is not None:
            try:
                return factory(str(path))
            except TypeError:
                pass
        return factory()

    @staticmethod
    def _frame_bytes(frame: bytes | bytearray | memoryview | AudioFrame) -> bytes:
        """Accept raw PCM bytes or an ``AudioFrame`` from the live pipeline."""
        if isinstance(frame, (bytes, bytearray, memoryview)):
            return bytes(frame)
        data = getattr(frame, "data", None)
        if isinstance(data, (bytes, bytearray, memoryview)):
            return bytes(data)
        raise TypeError(f"unsupported frame type: {type(frame).__name__}")

    @staticmethod
    def _decode(frame: bytes) -> list[int]:
        """Decode PCM16 little-endian bytes into signed samples."""
        usable = len(frame) - (len(frame) % 2)
        if usable <= 0:
            return []
        samples = array("h")
        samples.frombytes(frame[:usable])
        if sys.byteorder == "big":
            samples.byteswap()
        return list(samples)

    def _energy_is_speech(self, samples: list[int]) -> bool:
        total = 0
        for sample in samples:
            total += sample * sample
        rms = math.sqrt(total / len(samples)) / 32768.0
        return rms >= self._threshold

    def _silero_is_speech(self, samples: list[int]) -> bool:
        self._pending.extend(sample / 32768.0 for sample in samples)
        windows: list[list[float]] = []
        while len(self._pending) >= SILERO_WINDOW:
            windows.append(self._pending[:SILERO_WINDOW])
            del self._pending[:SILERO_WINDOW]
        if not windows:
            padding = SILERO_WINDOW - len(self._pending)
            windows.append(self._pending + [0.0] * padding)

        detected = False
        for window in windows:
            probability = self._run_silero(window)
            if probability >= self._threshold:
                detected = True
        return detected

    def _run_silero(self, window: list[float]) -> float:
        import numpy as np  # noqa: PLC0415 - only needed for the ONNX path

        session = self._session
        if session is None:
            raise RuntimeError("silero session is not loaded")

        feed: dict[str, Any] = {}
        for spec in session.get_inputs():
            name = spec.name
            if name == "sr":
                feed[name] = np.array([SILERO_SAMPLE_RATE], dtype=np.int64)
            elif name in {"state", "h"}:
                feed[name] = self._state if self._state is not None else self._state_window(128, np)
            elif name == "c":
                feed[name] = self._state_window(64, np)
            else:
                feed[name] = np.asarray([window], dtype=np.float32)

        outputs = session.run(None, feed)
        if len(outputs) > 1:
            self._state = outputs[1]
        return float(np.asarray(outputs[0]).reshape(-1)[0])

    @staticmethod
    def _state_window(size: int, np: Any) -> Any:
        return np.zeros((2, 1, size), dtype=np.float32)
