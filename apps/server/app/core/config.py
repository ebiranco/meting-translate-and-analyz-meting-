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

    # --- Audio capture -----------------------------------------------------
    # Device names are matched case-insensitively against the WASAPI list.
    audio_input_device: str | None = None
    audio_output_device: str | None = None
    audio_loopback_device: str | None = None
    audio_sample_rate: int = Field(default=16_000, ge=8_000, le=48_000)
    audio_frame_ms: int = Field(default=20, ge=10, le=100)
    audio_ducking_db: float = -12.0

    # --- VAD ---------------------------------------------------------------
    vad_enabled: bool = True
    vad_threshold: float = Field(default=0.5, ge=0.0, le=1.0)
    vad_min_silence_ms: int = Field(default=600, ge=100, le=5_000)
    vad_min_speech_ms: int = Field(default=250, ge=50, le=5_000)
    vad_model_path: Path | None = None

    # --- STT (faster-whisper) ---------------------------------------------
    whisper_model: str = "small"
    whisper_compute_type: Literal["int8", "int8_float16", "float32"] = "int8"
    whisper_cpu_threads: int = Field(default=4, ge=1, le=32)
    whisper_beam_size: int = Field(default=1, ge=1, le=5)
    stt_partial_interval_ms: int = Field(default=700, ge=200, le=5_000)
    stt_max_buffer_ms: int = Field(default=30_000, ge=2_000, le=120_000)

    # --- Translation -------------------------------------------------------
    translation_default_engine: str = "local-mt"
    translation_max_context: int = Field(default=3, ge=0, le=20)
    cloud_translation_base_url: str | None = None
    cloud_translation_api_key: str | None = None
    cloud_translation_model: str = "voxlink-mt"

    # --- TTS (hybrid: local Piper + optional cloud cloning) ----------------
    tts_mode: Literal["local", "cloud-clone"] = "local"
    piper_voice: str = "en_US-amy-low"
    piper_model_path: Path | None = None
    piper_binary: str = "piper"
    piper_speaker_id: int | None = None
    cloud_tts_base_url: str | None = None
    cloud_tts_api_key: str | None = None
    cloud_tts_voice_id: str | None = None
    cloud_tts_timeout_s: float = Field(default=20.0, ge=1.0, le=120.0)

    # --- Cloud providers (opt-in; unset keys simply disable a path) --------
    cloud_stt_provider: str = "local"
    cloud_stt_base_url: str | None = None
    cloud_stt_api_key: str | None = None
    cloud_tts_provider: str = "elevenlabs"
    cloud_clone_provider: str = "elevenlabs"
    cloud_translation_provider: str = "openai"
    elevenlabs_api_key: str | None = None
    openai_api_key: str | None = None
    deepl_api_key: str | None = None
    google_translate_api_key: str | None = None
    azure_speech_key: str | None = None
    azure_speech_region: str | None = None

    # --- Streaming / limits ------------------------------------------------
    # Heavy models are loaded lazily on first use unless this is enabled.
    preload_models: bool = False
    ws_max_frame_bytes: int = Field(default=1_048_576, ge=4096, le=16_777_216)
    ws_max_buffer_ms: int = Field(default=60_000, ge=5_000, le=600_000)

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

        # A custom VOXLINK_DATABASE_URL may point at a nested folder; SQLite
        # refuses to create the file if its parent does not exist.
        url = self.resolved_database_url
        if url.startswith("sqlite:///"):
            target = Path(url.removeprefix("sqlite:///"))
            if str(target) != ":memory:":
                target.expanduser().parent.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings instance."""
    return Settings()
