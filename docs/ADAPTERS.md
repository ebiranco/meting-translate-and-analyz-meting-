# Adapter guide

This is the contract between "the app" and "a model/runtime". Application code talks to these
interfaces; engines are replaceable.

Source of truth: `apps/server/app/adapters/base.py`.
TypeScript mirrors: `packages/shared/src/adapters.ts`.

## Lifecycle

```
construct(descriptor)
   │
   ▼
load() ──► is_loaded = True
   │
   ├── transcribe / stream          (STT)
   ├── translate / translate_batch  (translation)
   ├── synthesize / list_voices     (TTS)
   └── list_inputs / start_route …  (audio router)
   │
   ▼
unload() ──► is_loaded = False
```

Rules:

- `load()` is idempotent. Call `await super().load()` after allocating resources.
- `unload()` must not raise if called twice or before `load()`.
- `descriptor` is immutable metadata and is what `/api/v1/health` reports.
- Never read environment variables inside an adapter; receive configuration in `__init__`.

## Interfaces

### STTAdapter

```python
async def transcribe(self, request: TranscriptionRequest) -> list[TranscriptSegment]
async def stream(
    self, frames: AsyncIterator[AudioFrame], *, language: str | None = None
) -> AsyncIterator[TranscriptSegment]
```

- Input audio is PCM16, 16 kHz, mono by default.
- Emit partial segments (`is_final=False`) as soon as a hypothesis is stable enough.
- `confidence` is optional and normalized to 0..1.
- The CPU implementation uses faster-whisper with `compute_type="int8"` and a small beam.

### TranslationAdapter

```python
async def translate(self, request: TranslationRequest) -> TranslationResult
async def translate_batch(self, requests: list[TranslationRequest]) -> list[TranslationResult]
```

- `source_language="auto"` lets the adapter detect the language.
- `context` carries the previous few utterances for pronoun/terminology consistency.
- Populate `engine` with a stable identifier shown in the UI.

### TTSAdapter

```python
def synthesize(self, request: SpeechRequest) -> AsyncIterator[bytes]
async def list_voices(self) -> list[str]
```

- Yield raw PCM16 chunks; the caller handles playback/encoding.
- Stream: first chunk under ~300 ms on the target hardware.
- `mode="local"` must never touch the network.
- `mode="cloud-clone"` is opt-in and may be unavailable; raise a typed error so the caller can
  fall back.

### AudioRouter

```python
async def list_inputs(self) -> list[str]
async def list_outputs(self) -> list[str]
async def start_route(self, route: AudioRoute) -> None
async def stop_route(self, route_id: str) -> None
async def pump(self, frames: AsyncIterator[AudioFrame]) -> AsyncIterator[AudioFrame]
```

- Windows implementation will use WASAPI shared mode plus loopback capture.
- `pump()` taps the routed stream for STT and level meters without consuming it.
- Device ids must be stable across restarts where possible.

## Registering an adapter

Registration happens once, in the FastAPI lifespan:

```python
# apps/server/app/main.py
from app.adapters.stt.faster_whisper import FasterWhisperAdapter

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

The registry rejects duplicate `(kind, id)` pairs and raises `AdapterNotFoundError` on lookups.
Health output automatically includes every registered adapter.

## Adding an adapter — checklist

1. Create `apps/server/app/adapters/<kind>/<engine>.py`.
2. Subclass the right interface and implement every abstract method.
3. Accept configuration via constructor arguments; no global state.
4. Keep blocking work off the event loop (`asyncio.to_thread`, thread pool or process).
5. Add a `Dummy`/fake test that exercises lifecycle and payload shapes.
6. Register it in `app/adapters/factory.py` behind a settings flag if it is optional.
7. Update `docs/ARCHITECTURE.md` if the data flow or egress changes.

## Error handling conventions

- Adapter-specific failures raise `RuntimeError` subclasses defined next to the adapter.
- Missing engine, model or credential → `AdapterUnavailableError`; the factory records it and
  the app still starts. Routes translate it into a `503` with a readable message.
- Cloud/network failures must be recoverable; the caller decides whether to fall back.
- Never swallow exceptions silently; log with the adapter id and no secrets.

## Registered implementations

| Kind | Module | Notes |
|---|---|---|
| STT | `adapters/stt/faster_whisper.py` | CTranslate2 int8, lazy load, VAD-friendly |
| Translation | `adapters/translation/local_mt.py` | Offline table; `CloudMtAdapter` opt-in |
| TTS | `adapters/tts/piper.py` + `cloud_clone.py` | Hybrid service with fallback |
| Audio | `adapters/audio/wasapi.py` + `vad.py` | sounddevice capture, Silero/RMS VAD |

## Why keep the abstraction?

- Forces the API/UI to be written against capabilities, not one engine.
- Swapping faster-whisper, the MT table or Piper is a factory change, not a rewrite.
- Keeps CI free of multi-gigabyte model downloads: tests inject fakes.
