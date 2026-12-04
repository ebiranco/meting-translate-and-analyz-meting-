# Architecture

## Goals

1. **Local first.** Speech recognition, translation and default speech synthesis run on-device.
2. **CPU only.** The target is an iMac 2011 running Windows 10 without usable GPU acceleration.
3. **Real-time.** Translate while people speak; latency is more important than maximum accuracy.
4. **Swappable engines.** No application code may depend on a specific model runtime.
5. **Personal scale.** One user, one machine, one meeting at a time.

## Process model

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Tauri 2 (Rust)  apps/desktop                                             │
│  • window, lifecycle, sidecar supervision                                 │
│  • no audio or ML logic                                                  │
│                                                                          │
│  ┌────────────────────────────────────────────────────────────────────┐  │
│  │ WebView2 → apps/web (React 19 + Vite build)                        │  │
│  │  • session UI, transcript, teleprompter, settings, report view      │  │
│  │  • fetch() + WebSocket to the local API                            │  │
│  └───────────────▲────────────────────────────────────────────────────┘  │
└──────────────────│───────────────────────────────────────────────────────┘
                   │ HTTP / JSON + WebSocket
┌──────────────────▼───────────────────────────────────────────────────────┐
│ FastAPI  apps/server  (127.0.0.1:8000)                                   │
│  bundled as voxlink-server.exe in packaged builds                        │
│                                                                          │
│  api/routes ── services ── adapters                                      │
│                              ├── STTAdapter                             │
│                              ├── TranslationAdapter                     │
│                              ├── TTSAdapter                             │
│                              └── AudioRouter                            │
│                                                                          │
│  SQLAlchemy / SQLite  •  pydantic-settings  •  adapter registry          │
└──────────────────────────────────────────────────────────────────────────┘
```

Why a separate backend instead of Rust commands?

- Python has first-class support for faster-whisper/CTranslate2 and Piper.
- Models can be tested and profiled without opening a window.
- The same API serves the browser-only dev workflow and the packaged desktop app.
- Tauri remains replaceable.

The backend binds to `127.0.0.1` only. It is not a public server.

## Data flow (live pipeline, Phase 4)

```
mic / system loopback
        │  WASAPI, 16 kHz mono, 20 ms frames
        ▼
   AudioRouter ──► ring buffer ──► VAD / segmentation
        │                                │
        │                                ▼
        │                        STTAdapter (faster-whisper)
        │                                │ partial + final segments
        │                                ▼
        │                     WebSocket /stt/stream (JSON events)
        │                                │
        │                                ▼
        │                        TranslationAdapter
        │                                │ translated text
        │                                ▼
        │                        TTSAdapter (Piper / cloud clone)
        ▼                                │ PCM16 chunks
   level meters                          ▼
                                  speaker / virtual cable
```

Transcript segments are persisted after the final hypothesis. Meeting summaries are generated
from the stored transcript, not from live audio.

### Streaming protocol

The browser sends **binary** frames of little-endian PCM16, 16 kHz mono. The server replies with
JSON `StreamEvent` messages (`by_alias` camelCase):

| Type | Meaning |
|---|---|
| `ready` | The engine is loaded; audio frames are accepted |
| `partial` | In-progress hypothesis for a segment id |
| `final` | Final text plus an optional translation payload |
| `error` | Non-fatal engine error; the socket stays open when possible |

`sessionId` and `targetLanguage` are query parameters. When `sessionId` is present, finals are
translated server-side and persisted through the repository, so a reload shows the same lines.

### Pre-flight diagnostics

`GET /api/v1/diagnostics` reports whether STT, TTS and the audio router are registered or loaded.
`POST /api/v1/diagnostics/stt?sampleRate=…` accepts one raw PCM16 mono body (`audio/L16`) and
returns the recognized text plus timing without creating a session or a database row. The UI's
Diagnostics view uses it together with `/tts/speak` and browser-side playback. It also exposes a
microphone record/playback loop that never leaves the browser.

Device selection is split deliberately:

- **Browser** (`enumerateDevices`, `setSinkId`) owns microphone capture and output routing because
  those IDs are what `getUserMedia` and the `<audio>` element accept.
- **WASAPI** remains authoritative for loopback capture, feedback-loop validation and the
  VoiceMeeter / VB-Audio detection behind `GET /api/v1/audio/voicemeeter`.

Selections persist in `localStorage`; they are origin-scoped and meaningless to the server. See
[audio-setup.md](audio-setup.md) for AirPods/HFP and 48 kHz routing.


## Layers

| Layer | Location | May import |
|---|---|---|
| Domain models | `app/domain/models.py` | Pydantic only |
| Adapter contracts | `app/adapters/base.py` | domain models |
| Adapter registry | `app/adapters/registry.py` | contracts, domain |
| API routes | `app/api/routes/` | registry, domain, config |
| Services | `app/services/` | adapters via registry, domain, db |
| Persistence | `app/db/` | SQLAlchemy, config |

Concrete adapters live under `app/adapters/<kind>/<engine>.py` and are constructed **only** by
`app/adapters/factory.py`, called from the FastAPI lifespan. A missing engine raises
`AdapterUnavailableError` and is recorded in `app.state.adapter_errors`; startup continues.

## Adapter pattern

Every capability implements:

```
descriptor → load() → use → unload()
```

- `AdapterDescriptor` is immutable metadata exposed by the health endpoint.
- `load()` is idempotent and allocates models/devices/clients.
- `unload()` releases memory; it tolerates being called when not loaded.
- Interfaces are async so slow inference can move to worker threads without changing callers.

See [ADAPTERS.md](ADAPTERS.md).

## CPU-only design

- CTranslate2 `int8` for whisper; `float32` only as a fallback.
- Thread budget is explicit (`VOXLINK_CPU_THREADS`, `VOXLINK_WHISPER_CPU_THREADS`) and shared
  between STT and TTS to avoid oversubscription.
- Audio is processed in short frames with partial hypotheses; no full-meeting batch transcription
  during a live session.
- Model files are local under `apps/server/models/` (gitignored). No implicit downloads at runtime.
- The health endpoint exposes `device: "cpu"` so the UI can surface the constraint.

## Hybrid TTS

| Mode | Engine | Network | Use case |
|---|---|---|---|
| `local` (default) | Piper ONNX voice | none | everyday use, privacy |
| `cloud-clone` | external cloning API via `httpx` | text only | user's own cloned voice, opt-in |

Selection is per request (`SpeechRequest.mode`) and defaults from `VOXLINK_TTS_MODE`. A cloud
failure falls back to Piper and reports a warning; it never blocks the session.

## Persistence

SQLAlchemy 2.x with SQLite (`apps/server/data/voxlink.db` by default). Tables are created on
startup by `init_db()`:

- `progress` — singleton row (`id = 1`) with `phase` (1–4), `percent_complete` (0–100),
  `summary` and `updated_at`; CHECK constraints stop a bad write from corrupting the dashboard.
- `progress_reports` — append-only audit trail of progress updates.
- `setting_overrides` — persisted runtime preferences (`tts_mode`, `tts_voice`), so a change
  survives a restart without mutating process-wide settings.
- `meeting_sessions` — one row per recorded meeting, with status and language pair.
- `transcript_segments` — final/partial lines with speaker, timing and confidence.
- `translations` — one translated text per segment and target language.
- `meeting_reports` — generated summary and decisions for a session.
- `action_items` — extracted tasks with owner, due date and completion flag.

All writes go through `app/db/repository.py`, which is the single place that maps rows to the
Pydantic domain models returned by the API.

### Runtime settings bridge

`app/services/runtime.py` (`RuntimeSettings`) is the only path that changes a live adapter from a
stored preference. The settings route and the orchestrator both call `orchestrator.set_override`
and then `runtime.apply_from_db()`, which pushes `tts_mode`/`tts_voice` into
`HybridTtsService.apply_overrides`. The UI and chat therefore cannot disagree about the active
voice, and no restart is required.

Relative SQLite URLs resolve against `data_dir`, so the server behaves the same regardless of the
working directory.

## In-App Orchestrator

The orchestrator is a **local, deterministic service** (`app/services/orchestrator.py`), not a
cloud model. The desktop app must keep working offline and meeting data must never leave the
machine, so the agent interprets a small command language instead of calling an LLM. Replacing it
with a local LLM later only changes the body of `orchestrator.chat()`; the contract stays the same.

Flow:

```
OrchestratorPanel (React)
   │  POST /api/v1/orchestrator/chat { message }
   ▼
app/api/routes/orchestrator.py  ──►  app/services/orchestrator.py
   │                                     │  session_scope()
   │                                     ▼
   │                                SQLite: progress, progress_reports, setting_overrides
   ◄── { reply, intent, progress, actions }
```

- The route offloads to a worker thread (`asyncio.to_thread`) so SQLite never blocks the loop.
- `GET/PUT /api/v1/progress` and `GET /api/v1/progress/reports` give the UI the same data without
  going through chat, which keeps the dashboard useful when chat is unavailable.
- Supported intents: `status`, `help`, `set_phase`, `set_progress`, `set_tts_voice`,
  `set_tts_mode`, `unknown`.
- TTS mode and voice are written to `setting_overrides`; adapters read them when they load in a
  later phase. Nothing here sends audio or text off-device.

## Desktop widget window

`apps/web` renders two surfaces from one bundle:

- `index.html` - the main workspace, requested by the `main` window.
- `index.html?widget=1` - a transparent, frameless, always-on-top `widget` window that floats over
  a video call.

`toggle_widget` in `apps/desktop/src-tauri/src/lib.rs` builds the window lazily with
`WebviewWindowBuilder` (`transparent`, `decorations(false)`, `always_on_top`, `skip_taskbar`,
`shadow(false)`) and closes it on request. The capabilities file grants both windows the drag,
close, minimize and always-on-top permissions.

The two WebViews do not share React state. The main window publishes a compact snapshot
(`lib/widget-bus.ts`) over `BroadcastChannel` with a `localStorage` fallback; the widget subscribes
to it. No engine, audio or API logic lives in the widget - it is a renderer only.

## Bilingual interface (EN / FA)

`lib/i18n.tsx` owns a flat dictionary (`en`, `fa`), the document direction and the locale
persistence. Setting the locale writes `lang`, `dir` and `data-locale` on `<html>`, so layout
mirroring happens through CSS logical properties instead of per-component RTL branches. Fonts are
bundled (`@fontsource-variable/inter`, `@fontsource-variable/vazirmatn`) so both languages render
offline. `src/index.css` contains the Liquid Glass 2.0 tokens, glass layers, depth utilities and the
single motion curve used across the app.

## Presentation parsing

`POST /api/v1/presentations/parse` accepts a multipart file up to 12 MB (`.pdf`, `.docx`, `.md`,
`.txt`). `app/services/presentations.py` extracts blocks (`pypdf` per page, `python-docx` styles,
a hand-written Markdown parser, paragraph fallback), groups them into sections, turns bullets into
key points and assigns a 150 wpm budget with cumulative `start_seconds`. The upload is held in
memory and never written to disk. Parsing runs in a worker thread; corrupt or password-protected
files return a 400 instead of a 500.

## Cloud connection probes

`GET /api/v1/connections` reports which capability has credentials (never the secret).
`POST /api/v1/connections/test` and `/test-all` issue one read-only request per provider
(`/user`, `/models`, `/voices/list`, `/usage`, `/languages`) with an 8 second timeout. The httpx
client is created through an injectable factory so tests use a fake transport. Failures are normal
result payloads; keys are redacted from every message.

## Local / cloud modes

`setting_overrides` persists `stt_mode`, `translation_mode`, `tts_mode` and `cloning_mode`.
`RuntimeSettings.modes()` maps them to the `ServiceModes` payload shown in the header badge.
Live translation uses the cloud adapter only when the mode is `cloud` **and** the adapter reports
configured credentials; otherwise the local engine stays in charge. Cloud STT has no adapter yet,
so its switch is disabled in the UI rather than silently ignored.

## Configuration

All settings use the `VOXLINK_` environment prefix and load from `apps/server/.env`:

| Key | Default | Meaning |
|---|---|---|
| `VOXLINK_ENVIRONMENT` | `development` | `development` / `test` / `production` |
| `VOXLINK_HOST` / `VOXLINK_PORT` | `127.0.0.1` / `8000` | bind address |
| `VOXLINK_DEVICE` | `cpu` | locked to CPU by design |
| `VOXLINK_WHISPER_MODEL` | `small` | tiny / base / small / medium |
| `VOXLINK_WHISPER_COMPUTE_TYPE` | `int8` | CTranslate2 compute type |
| `VOXLINK_WHISPER_CPU_THREADS` | `4` | STT thread budget |
| `VOXLINK_PIPER_VOICE` | `en_US-amy-low` | local voice id |
| `VOXLINK_TTS_MODE` | `local` | `local` or `cloud-clone` |
| `VOXLINK_CLOUD_TTS_*` | empty | opt-in cloud credentials |
| `VOXLINK_CLOUD_STT_PROVIDER` | `local` | reserved; no cloud STT adapter yet |
| `VOXLINK_CLOUD_TTS_PROVIDER` | `elevenlabs` | provider used for the TTS badge and probe |
| `VOXLINK_CLOUD_CLONE_PROVIDER` | `elevenlabs` | provider used for voice cloning |
| `VOXLINK_CLOUD_TRANSLATION_PROVIDER` | `openai` | provider used for the translation probe |
| `VOXLINK_ELEVENLABS_API_KEY` | empty | ElevenLabs credential |
| `VOXLINK_OPENAI_API_KEY` | empty | OpenAI / OpenAI-compatible credential |
| `VOXLINK_DEEPL_API_KEY` | empty | DeepL credential |
| `VOXLINK_GOOGLE_TRANSLATE_API_KEY` | empty | Google Translate credential |
| `VOXLINK_AZURE_SPEECH_KEY` / `_REGION` | empty | Azure Speech credential |
| `VOXLINK_DATABASE_URL` | `sqlite:///./voxlink.db` | relative to data dir |

## Security & privacy

- Loopback-only API, no authentication (single-user desktop app). CORS allows the Vite dev origin
  and `tauri://localhost`.
- No telemetry, analytics or crash reporting.
- Secrets only in `.env`; never committed or logged.
- Cloud TTS is the only intentional egress point and is disabled by default.
- Cloud connection tests send a read-only request with the supplied key; the key is never
  persisted, logged or echoed back. Provider keys are read from the environment only.
- A remote presentation file is parsed in memory and discarded; nothing is written to `data/`.
- CSP in `tauri.conf.json` restricts connections to `self` plus `127.0.0.1:8000`.

## Testing strategy

- Unit tests for adapter contracts, registry behavior and health payloads.
- Adapter implementations tested with tiny fixture models or fakes; CI never downloads weights.
- Repository tests use a temporary SQLite database and cover bilingual segments, reports and export.
- API tests cover settings hot-reload, streaming contracts, diagnostics and the session lifecycle.
- VoiceMeeter detection is unit-tested with injected endpoint lists, including 44.1 kHz and
  missing-driver cases.
- Frontend typecheck plus production build is the release gate; `npm run check` runs both.
- Memory budget verification: `scripts/measure-memory.ps1` samples the live processes and fails
  above the 3 GB ceiling documented in `docs/HARDWARE.md`.

## Known trade-offs

- HTTP JSON handles control messages; live audio uses the WebSocket at `/api/v1/stt/stream`.
- SQLite is sufficient for personal use; schema changes are additive and applied on startup.
- The deterministic orchestrator is intentionally offline. Replacing it with a local LLM only
  requires changing `app/services/orchestrator.py`, not the route or the UI.
- The Rust shell supervises the sidecar but does not implement tray/auto-start yet (deferred).
