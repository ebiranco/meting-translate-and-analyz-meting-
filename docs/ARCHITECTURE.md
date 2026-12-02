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
│  • window, lifecycle, future auto-update                                 │
│  • no audio or ML logic                                                  │
│                                                                          │
│  ┌────────────────────────────────────────────────────────────────────┐  │
│  │ WebView2 → apps/web (React 19 + Vite build)                        │  │
│  │  • session UI, transcript, settings, report view                   │  │
│  │  • fetch() to the local API                                        │  │
│  └───────────────▲────────────────────────────────────────────────────┘  │
└──────────────────│───────────────────────────────────────────────────────┘
                   │ HTTP / JSON (+ future SSE/WebSocket)
┌──────────────────▼───────────────────────────────────────────────────────┐
│ FastAPI  apps/server  (127.0.0.1:8000)                                   │
│                                                                          │
│  api/routes ── services (future) ── adapters                             │
│                                      ├── STTAdapter                     │
│                                      ├── TranslationAdapter             │
│                                      ├── TTSAdapter                     │
│                                      └── AudioRouter                    │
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

## Data flow (target, Phase 3)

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

## Layers

| Layer | Location | May import |
|---|---|---|
| Domain models | `app/domain/models.py` | Pydantic only |
| Adapter contracts | `app/adapters/base.py` | domain models |
| Adapter registry | `app/adapters/registry.py` | contracts, domain |
| API routes | `app/api/routes/` | registry, domain, config |
| Services (future) | `app/services/` | adapters via registry, domain, db |
| Persistence | `app/db/` | SQLAlchemy, config |

Concrete adapters live under `app/adapters/<kind>/<engine>.py` and are imported **only** by the
startup wiring in `app/main.py`.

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
startup by `init_db()`. Currently shipped:

- `progress` — singleton row (`id = 1`) with `phase` (1–4), `percent_complete` (0–100),
  `summary` and `updated_at`; CHECK constraints stop a bad write from corrupting the dashboard.
- `progress_reports` — append-only audit trail of progress updates.
- `setting_overrides` — persisted runtime preferences (for example `tts_voice`), so an
  orchestrator change survives a restart without mutating process-wide settings.

Planned:

- `meeting_sessions`
- `transcript_segments`
- `translations`
- `meeting_reports`
- `action_items`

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
| `VOXLINK_DATABASE_URL` | `sqlite:///./voxlink.db` | relative to data dir |

## Security & privacy

- Loopback-only API, no authentication (single-user desktop app). CORS allows the Vite dev origin
  and `tauri://localhost`.
- No telemetry, analytics or crash reporting.
- Secrets only in `.env`; never committed or logged.
- Cloud TTS is the only intentional egress point and is disabled by default.
- CSP in `tauri.conf.json` restricts connections to `self` plus `127.0.0.1:8000`.

## Testing strategy

- Unit tests for adapter contracts, registry behavior and health payloads.
- Adapter implementations tested with tiny fixture models or fakes; CI never downloads weights.
- Frontend typecheck plus production build is the Phase 1 gate.
- End-to-end latency measurements belong in `docs/HARDWARE.md` once Phase 3 lands.

## Known trade-offs

- HTTP JSON is enough for control messages; streaming audio will need WebSocket or SSE in Phase 3.
- SQLite is sufficient for personal use; no migration framework is configured yet.
- The Rust shell does not sidecar the Python process yet; Phase 4 adds packaging/lifecycle.
