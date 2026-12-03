"""CPU/RAM budget guardrails for the target Windows 10 machine.

These are static checks, not a profiler: they fail when the *defaults* would
push a single session over the documented 3 GB ceiling. Real measurements are
taken with ``scripts/measure-memory.ps1`` during a meeting.
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import Settings

#: Approximate resident memory for each whisper model at int8 (docs/HARDWARE.md).
WHISPER_MB = {"tiny": 1_200, "base": 1_500, "small": 2_000, "medium": 4_500}
BASE_OVERHEAD_MB = 300
PIPER_MB = 300
CEILING_MB = 3_072


def test_defaults_fit_the_3gb_budget() -> None:
    settings = Settings(_env_file=None)

    assert settings.device == "cpu"
    assert settings.whisper_compute_type == "int8"
    assert settings.preload_models is False
    assert settings.whisper_model in {"tiny", "base", "small"}

    estimate = BASE_OVERHEAD_MB + WHISPER_MB[settings.whisper_model] + PIPER_MB
    assert estimate <= CEILING_MB


def test_thread_budget_is_bounded() -> None:
    settings = Settings(_env_file=None)

    assert 1 <= settings.whisper_cpu_threads <= 8
    assert 1 <= settings.cpu_threads <= 8
    assert settings.whisper_cpu_threads <= settings.cpu_threads * 2


def test_cpu_threads_reject_unrealistic_values() -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, cpu_threads=64)
    with pytest.raises(ValidationError):
        Settings(_env_file=None, whisper_cpu_threads=0)


def test_gpu_is_not_a_supported_device() -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, device="cuda")  # type: ignore[arg-type]
