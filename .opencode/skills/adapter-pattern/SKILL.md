---
name: Adapter Pattern (STT / TTS)
description: Design and implement VoxLink capability adapters (STT, translation, TTS, audio router) without leaking engine details into the app. Use when adding an engine, changing an adapter interface, writing adapter tests, or debugging lifecycle and threading problems.
---

# Adapter pattern for VoxLink

Source of truth: `apps/server/app/adapters/base.py`.
Contract guide: `docs/ADAPTERS.md`.
TypeScript mirrors: `packages/shared/src/adapters.ts`.

The application layer depends **only** on the abstract interfaces. Concrete engines are
replaceable and never imported by routes, services, or the UI.

## Lifecycle

```
construct(descriptor)
   │
   ▼
load() ──► is_loaded = True
   │
   ├── transcribe / stream            (STT)
   ├── translate / translate_batch    (translation)
   ├── synthesize / list_voices       (TTS)
   └── list_inputs / start_route …    (audio router)
   │
   ▼
unload() ──► is_loaded = False
```

Rules:

1. `load()` is idempotent. Allocate resources, then call `await super().load()`.
2. `unload()` must not raise when called twice or before `load()`. Release in `finally`.
3. `descriptor` is immutable metadata and is what `/api/v1/health` reports.
4. Configuration arrives through `__init__`. Never read environment variables in an adapter.

## Minimal STT adapter

```python
from collections.abc import AsyncIterator

from app.adapters.base import AdapterDescriptor, STTAdapter
from app.domain.models import (
    AdapterKind,
    AudioFrame,
    TranscriptionRequest,
    TranscriptSegment,
)


class FasterWhisperAdapter(STTAdapter):
    kind = AdapterKind.STT

    def __init__(self, *, model_size: str, compute_type: str, cpu_threads: int,
                 models_dir: str) -> None:
        super().__init__(
            AdapterDescriptor(
                id="faster-whisper",
                name="faster-whisper",
                location=ProviderLocation.LOCAL,
            )
        )
        self._model_size = model_size
        self._compute_type = compute_type
        self._cpu_threads = cpu_threads
        self._models_dir = models_dir
        self._model = None

    async def load(self) -> None:
        if self.is_loaded:
            return
        # Blocking model load must not block the event loop.
        self._model = await asyncio.to_thread(self._build_model)
        await super().load()

    async def unload(self) -> None:
        try:
            self._model = None
        finally:
            await super().unload()

    async def transcribe(self, request: TranscriptionRequest) -> list[TranscriptSegment]:
        self._require_loaded()
        return await asyncio.to_thread(self._transcribe_sync, request)

    async def stream(self, frames: AsyncIterator[AudioFrame], *,
                     language: str | None = None) -> AsyncIterator[TranscriptSegment]:
        self._require_loaded()
        async for frame in frames:
            for segment in await asyncio.to_thread(self._push, frame, language):
                yield segment
```

## Design rules

- **No globals.** One adapter instance per engine, registered in the FastAPI lifespan.
- **No import-time work.** Importing a module must not load weights, open devices, or read env.
- **Async surface, sync core.** Use `asyncio.to_thread` (or a dedicated executor) for CPU work.
  Never run Whisper/Piper inline on the event loop.
- **Stream early.** STT yields partials with `is_final=False`; TTS yields the first PCM16 chunk
  as soon as possible. First-audio latency beats throughput.
- **Typed failures.** Define `RuntimeError` subclasses next to the adapter
  (`AdapterNotReadyError`, `VoiceUnavailableError`). The caller decides whether to fall back.
- **No silent fallback across providers.** If cloud cloning fails, fall back to local Piper and
  surface a warning. Never switch to a different cloud provider silently.
- **Secrets stay out.** Accept credentials via constructor/config; never log keys, voice
  samples, or synthesized audio.

## Interface cheat sheet

| Interface | Must implement | Notes |
|---|---|---|
| `STTAdapter` | `transcribe`, `stream` | PCM16 16 kHz mono; partial + final segments; confidence 0..1. |
| `TranslationAdapter` | `translate`, `translate_batch` | `source_language="auto"`; carry recent `context`; set stable `engine`. |
| `TTSAdapter` | `synthesize`, `list_voices` | Yield raw PCM16; `mode="local"` never touches network. |
| `AudioRouter` | `list_inputs`, `list_outputs`, `start_route`, `stop_route`, `pump` | Stable device IDs; `pump()` taps without consuming. |

## Registration

Register once, during the FastAPI lifespan in `app/main.py`:

```python
registry = AdapterRegistry()
registry.register(
    FasterWhisperAdapter(
        model_size=settings.whisper_model,
        compute_type=settings.whisper_compute_type,
        cpu_threads=settings.whisper_cpu_threads,
        models_dir=settings.models_dir,
    )
)
app.state.adapters = registry
await registry.load_all()
```

The registry rejects duplicate `(kind, id)` pairs and raises `AdapterNotFoundError` on lookup.
Optional engines are registered behind a settings flag.

## CPU and memory budget

- faster-whisper `tiny`/`small`/`medium`, `compute_type="int8"`, small beam.
- Piper low/medium voices.
- STT default 4 threads, TTS 1–2, shared through `VOXLINK_*` settings. Never let both take all
  cores.
- No GPU runtime dependency, no multi-GB download at install time.
- Do not run Whisper `medium` plus a large MT model on 8 GB RAM.

## Tests (required for every adapter)

Use a fake model; CI must pass with no weights and no network.

```python
async def test_lifecycle_is_idempotent() -> None:
    adapter = FakeSTTAdapter()
    await adapter.unload()          # safe before load
    await adapter.load()
    await adapter.load()            # idempotent
    assert adapter.is_loaded
    await adapter.unload()
    await adapter.unload()
    assert not adapter.is_loaded


async def test_stream_emits_partials_then_final() -> None:
    adapter = FakeSTTAdapter()
    await adapter.load()
    segments = [s async for s in adapter.stream(fake_frames())]
    assert segments[0].is_final is False
    assert segments[-1].is_final is True
```

Cover: lifecycle idempotency, payload shapes, partial→final ordering, typed errors for missing
models, and fallback behavior for cloud adapters.

## Anti-patterns

- Importing `faster_whisper`, `piper`, or a cloud SDK from a route or service.
- Loading a model in `__init__` or at module import.
- Catching `Exception` and returning empty results.
- Blocking the event loop with inference or device I/O.
- Hard-coding a device name or a model path.
- Adding a cloud call that can carry meeting audio without an explicit opt-in setting and a
  `docs/ARCHITECTURE.md` update.
