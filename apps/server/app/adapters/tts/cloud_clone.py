"""Opt-in cloud voice-cloning text-to-speech adapter.

Cloud cloning is the only TTS path allowed to send text off-device. It is
selected per session (``tts_mode="cloud-clone"``) and degrades to local Piper
on any failure; credentials are never logged.

Wire contract: ``POST {cloud_tts_base_url.rstrip('/')}/tts/stream`` with a JSON
``{"text", "voice_id", "language", "sample_rate"}`` body and ``Authorization:
Bearer <api_key>``. The response body is raw PCM16 little-endian audio.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from typing import Protocol

from app.adapters.base import AdapterDescriptor, AdapterUnavailableError, TTSAdapter
from app.core.config import Settings, get_settings
from app.domain.models import ProviderLocation, SpeechRequest

PCM_CHUNK_BYTES = 4096

_MISSING_CREDENTIALS = (
    "Cloud voice cloning is not configured. Set VOXLINK_CLOUD_TTS_BASE_URL and "
    "VOXLINK_CLOUD_TTS_API_KEY, or inject a client_factory. Falling back to local "
    "Piper is expected."
)


class CloudStreamClient(Protocol):
    """Minimal streaming client a ``client_factory`` may return."""

    def stream_pcm(self, request: SpeechRequest) -> AsyncIterator[bytes]:
        """Yield raw PCM16 chunks for ``request`` or raise on any failure."""
        ...


class _HttpCloudClient:
    """Lazy ``httpx`` streaming client. ``httpx`` is imported on first use."""

    def __init__(self, base_url: str, api_key: str, timeout_s: float) -> None:
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._timeout_s = timeout_s

    @property
    def endpoint(self) -> str:
        return f"{self._base_url}/tts/stream"

    async def stream_pcm(self, request: SpeechRequest) -> AsyncIterator[bytes]:
        import httpx

        payload = request.model_dump(
            mode="json",
            include={"text", "voice_id", "language", "sample_rate"},
        )
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Accept": "audio/pcm",
        }
        async with (
            httpx.AsyncClient(timeout=self._timeout_s) as client,
            client.stream("POST", self.endpoint, json=payload, headers=headers) as response,
        ):
            response.raise_for_status()
            async for chunk in response.aiter_bytes():
                if chunk:
                    yield chunk


class CloudCloneAdapter(TTSAdapter):
    """Cloud voice cloning with an automatic local-Piper fallback.

    ``local`` must be a loaded local :class:`TTSAdapter`; it is used whenever the
    cloud call fails, so playback continues with a non-fatal degradation.
    """

    def __init__(
        self,
        settings: Settings | None = None,
        local: TTSAdapter | None = None,
        client_factory: Callable[[], CloudStreamClient] | None = None,
    ) -> None:
        super().__init__(
            AdapterDescriptor(
                id="cloud-clone",
                name="Cloud voice clone",
                location=ProviderLocation.CLOUD,
                cpu_capable=False,
            )
        )
        self._settings = settings if settings is not None else get_settings()
        self._local = local
        self._client_factory = client_factory
        self._client: CloudStreamClient | None = None
        self._default_voice = self._settings.cloud_tts_voice_id

    # --- Lifecycle ---------------------------------------------------------

    async def load(self) -> None:
        """Create the streaming client. Raises when credentials are missing."""
        if self.is_loaded:
            return
        if self._client_factory is not None:
            self._client = self._client_factory()
        elif self._settings.cloud_tts_base_url and self._settings.cloud_tts_api_key:
            self._client = _HttpCloudClient(
                base_url=self._settings.cloud_tts_base_url,
                api_key=self._settings.cloud_tts_api_key,
                timeout_s=self._settings.cloud_tts_timeout_s,
            )
        else:
            raise AdapterUnavailableError(_MISSING_CREDENTIALS)
        await super().load()

    async def unload(self) -> None:
        """Drop the client. Safe before ``load()`` and safe to call twice."""
        try:
            self._client = None
        finally:
            await super().unload()

    # --- TTSAdapter --------------------------------------------------------

    async def list_voices(self) -> list[str]:
        """Merge the configured cloud voice id with the local voice list."""
        voices: set[str] = set()
        if self._default_voice:
            voices.add(self._default_voice)
        if self._local is not None:
            try:
                voices.update(await self._local.list_voices())
            except AdapterUnavailableError:
                pass
        return sorted(voices)

    async def synthesize(self, request: SpeechRequest) -> AsyncIterator[bytes]:
        """Stream cloud PCM16, falling back to local audio on any error."""
        if not self.is_loaded or self._client is None:
            async for chunk in self._local_stream(request):
                yield chunk
            return
        cloud_request = request
        if request.voice_id is None and self._default_voice:
            cloud_request = request.model_copy(update={"voice_id": self._default_voice})
        try:
            async for chunk in self._client.stream_pcm(cloud_request):
                async for piece in self._chunked(chunk):
                    if piece:
                        yield piece
        except Exception as exc:  # any cloud failure must not break playback
            if self._local is None:
                raise AdapterUnavailableError(
                    "Cloud voice cloning failed and no local fallback is configured"
                ) from exc
            async for chunk in self._local_stream(request):
                yield chunk

    # --- Internals ---------------------------------------------------------

    async def _local_stream(self, request: SpeechRequest) -> AsyncIterator[bytes]:
        if self._local is None:
            raise AdapterUnavailableError(
                "Cloud voice cloning is unavailable and no local fallback is configured"
            )
        async for chunk in self._local.synthesize(request):
            yield chunk

    @staticmethod
    async def _chunked(data: bytes) -> AsyncIterator[bytes]:
        for start in range(0, len(data), PCM_CHUNK_BYTES):
            yield data[start : start + PCM_CHUNK_BYTES]


__all__ = ["CloudCloneAdapter", "CloudStreamClient", "PCM_CHUNK_BYTES"]
