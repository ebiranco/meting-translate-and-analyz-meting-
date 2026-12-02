"""Typed application settings.

All values can be provided through environment variables prefixed with
``VOXLINK_`` or through ``apps/server/.env``. The defaults describe the target
machine: CPU-only inference on Windows 10.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVER_ROOT = Path(__file__).resolve().parents[2]
REPO_ROOT = SERVER_ROOT.parents[1]


class Settings(BaseSettings):
    """Runtime configuration for the API and its adapters."""

    model_config = SettingsConfigDict(
        env_file=SERVER_ROOT / ".env",
        env_prefix="VOXLINK_",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # --- Service -----------------------------------------------------------
    app_name: str = "VoxLink API"
    service_id: str = "voxlink-server"
    version: str = "0.1.0"
    environment: Literal["development", "test", "production"] = "development"
    host: str = "127.0.0.1"
    port: int = 8000
    api_prefix: str = "/api/v1"
    log_level: str = "INFO"

    # --- Hardware ----------------------------------------------------------
    # Deliberately locked to CPU: the target is an iMac 2011 running Windows 10
    # with no usable GPU acceleration.
    device: Literal["cpu"] = "cpu"
    cpu_threads: int = Field(default=4, ge=1, le=32)

    # --- Storage -----------------------------------------------------------
    data_dir: Path = SERVER_ROOT / "data"
    models_dir: Path = SERVER_ROOT / "models"
    # Relative SQLite paths resolve against ``data_dir`` (see
    # ``resolved_database_url``), so ``./voxlink.db`` becomes
    # ``apps/server/data/voxlink.db`` regardless of the launch directory.
    database_url: str = "sqlite:///./voxlink.db"

    # --- STT (faster-whisper) ---------------------------------------------
    whisper_model: str = "small"
    whisper_compute_type: Literal["int8", "int8_float16", "float32"] = "int8"
    whisper_cpu_threads: int = Field(default=4, ge=1, le=32)
    whisper_beam_size: int = Field(default=1, ge=1, le=5)

    # --- Translation -------------------------------------------------------
    # The concrete engine is chosen by the adapter in a later phase.
    translation_default_engine: str = "local-mt"

    # --- TTS (hybrid: local Piper + optional cloud cloning) ----------------
    tts_mode: Literal["local", "cloud-clone"] = "local"
    piper_voice: str = "en_US-amy-low"
    piper_speaker_id: int | None = None
    cloud_tts_base_url: str | None = None
    cloud_tts_api_key: str | None = None
    cloud_tts_voice_id: str | None = None

    # --- CORS --------------------------------------------------------------
    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "tauri://localhost",
        "http://tauri.localhost",
        "https://tauri.localhost",
    ]

    @property
    def is_development(self) -> bool:
        return self.environment == "development"

    @property
    def resolved_database_url(self) -> str:
        """Resolve relative SQLite URLs against the data directory.

        Keeps ``sqlite:///./voxlink.db`` stable no matter which directory the
        server is launched from.
        """
        prefix = "sqlite:///./"
        if self.database_url.startswith(prefix):
            relative = self.database_url.removeprefix(prefix)
            return f"sqlite:///{(self.data_dir / relative).as_posix()}"
        return self.database_url

    def ensure_directories(self) -> None:
        """Create the writable local directories on startup."""
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.models_dir.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings instance."""
    return Settings()
