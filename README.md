# VoxLink

Real-time speech-to-speech translation and meeting assistant, built for personal use on
**Windows 10** — targeting an iMac 2011 with **CPU-only inference**.

> **Status: Phase 4 of 4 — complete.**
> Live audio capture, streaming transcription, translation, speech output, teleprompter,
> bilingual reports and desktop packaging are implemented. Heavy models load lazily and every
> engine degrades gracefully when its weights or credentials are missing.

---

## What this project does

- Capture microphone and system audio (loopback) during calls and meetings.
- Transcribe speech locally with **faster-whisper** (CTranslate2, int8, CPU).
- Translate each utterance into the target language.
- Speak the translation with **Piper** locally, or optionally with a cloud voice-cloning API.
- Keep a transcript, then generate meeting notes, decisions and action items.
- Show everything in a Tauri 2 desktop app backed by a local FastAPI service.
- Follow a script in the teleprompter with fuzzy matching and time-budget warnings.

Everything local runs on CPU. Cloud is opt-in, never required for core functionality.

## Architecture

```
┌───────────────────────────── Tauri 2 shell (Rust) ─────────────────────────────┐
│                                                                                │
│   apps/web — React 19 + TypeScript + Vite + Tailwind + shadcn/ui               │
│        │  HTTP (127.0.0.1:8000)                                                 │
│        ▼                                                                        │
│   apps/server — FastAPI                                                         │
│        ├── STTAdapter        → faster-whisper (local, CPU)                     │
│        ├── TranslationAdapter→ local MT (cloud optional)                       │
│        ├── TTSAdapter        → Piper (local) + cloud voice cloning (opt-in)    │
│        └── AudioRouter       → WASAPI capture / loopback / virtual cable       │
│                                                                                │
└────────────────────────────────────────────────────────────────────────────────┘
```

The browser-only workflow (`npm run dev`) is fully supported; Tauri wraps the same build.

## Repository layout

```
/
├── apps/
│   ├── desktop/            # Tauri 2 shell (Rust) — wraps apps/web
│   │   └── src-tauri/
│   ├── web/                # React 19 + TypeScript + Vite frontend
│   └── server/             # Python FastAPI backend
├── packages/
│   └── shared/             # Shared types, constants, adapter interfaces
├── docs/                   # Architecture, adapters, audio setup, hardware, roadmap
├── scripts/                # Setup, dev, check and icon scripts
├── .opencode/              # Project skills for AI agents (dev-only)
├── tools/                  # Local dev harnesses, gitignored (OpenVorld)
├── AGENTS.md               # Instructions for AI agents working in this repo
├── opencode.json           # Providers, plugins, MCP servers, agent models
└── README.md
```

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | 20.19+ (24 LTS tested) | npm workspaces |
| Python | 3.11 / 3.12 (3.13 tested for the API) | `piper-tts` wheels lag behind 3.13 |
| Rust | 1.77.2+ | Only needed to build the Tauri shell |
| WebView2 | Evergreen | Preinstalled on most Windows 10 systems |
| Visual C++ Build Tools | optional | Needed by some Python wheels |

No GPU, CUDA or Vulkan runtime is expected or used.

## Quick start

The fastest path — one command that checks prerequisites, installs what is missing, starts both
servers and opens the browser:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/run-app.ps1
# or: npm start
```

The VoiceMeeter / AirPods audio setup needs Administrator rights and GUI installers, so it stays
manual: follow [docs/MANUAL-SETUP.md](docs/MANUAL-SETUP.md).

Manual equivalent:

```powershell
# 1. JavaScript dependencies
npm install

# 2. Backend virtual environment
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r apps/server/requirements.txt

# 3. Environment files
Copy-Item apps/server/.env.example apps/server/.env

# 4. Run the API
python -m uvicorn app.main:app --app-dir apps/server --reload --port 8000

# 5. In a second terminal: run the React UI
npm run dev
#    → http://127.0.0.1:5173
```

Or use the helper scripts:

```powershell
powershell -File scripts/setup.ps1     # install everything, create .env files
powershell -File scripts/dev.ps1       # API + Vite together
powershell -File scripts/dev.ps1 -Desktop   # API + Tauri dev window
```

Desktop build (requires Rust):

```powershell
npm run tauri:dev      # dev window pointed at Vite on 127.0.0.1:5173
npm run sidecar        # freeze the FastAPI backend with PyInstaller
npm run tauri:build    # MSI/NSIS installer in apps/desktop/src-tauri/target/release/bundle
```

`npm run sidecar` writes `apps/desktop/src-tauri/binaries/voxlink-server-<target-triple>.exe`,
which the Tauri shell starts automatically and stops on exit. Model weights are never embedded;
point `VOXLINK_MODELS_DIR` at a folder next to the installed app. See
[docs/PACKAGING.md](docs/PACKAGING.md).

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Vite dev server for `apps/web` |
| `npm run dev:desktop` | Tauri dev window (builds/runs the Rust shell) |
| `npm run build` | Typecheck + production build of the React app |
| `npm run typecheck` | TypeScript project references for web + shared |
| `npm run server` | FastAPI with reload on port 8000 |
| `npm run sidecar` | Build the PyInstaller backend sidecar |
| `npm run check` | Typecheck, lint, backend tests and production build |
| `npm run tauri` | Pass-through to the Tauri CLI |

## Development tooling

Project skills, multi-model plugins, MCP servers and the OpenVorld monitoring dashboard are
**development-only**. They are never imported by the app and never bundled into the Tauri build.

- Skills: `.opencode/skills/` (`dev-references`, `audio-routing`, `adapter-pattern`)
- Plugins and MCP: `opencode.json`
- OpenVorld: `tools/OpenVorld` (gitignored) — launch with
  `powershell -File scripts/openvorld.ps1`

See [docs/DEVELOPMENT-TOOLS.md](docs/DEVELOPMENT-TOOLS.md) for setup, credentials and isolation
rules.

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/health` | Service status, device and adapter inventory |
| `GET` | `/health` | Unversioned alias for supervisors |
| `GET` | `/api/v1/audio/devices` | WASAPI input, output and loopback devices |
| `GET` | `/api/v1/audio/voicemeeter` | VoiceMeeter / VB-Audio endpoint and 48 kHz check |
| `GET` | `/api/v1/diagnostics` | Standalone STT/TTS/audio availability |
| `POST` | `/api/v1/diagnostics/stt` | Transcribe a short PCM16 diagnostic recording |
| `POST` | `/api/v1/stt` | Batch transcription of an uploaded clip |
| `WS` | `/api/v1/stt/stream` | Streaming PCM16 → partial/final transcript events |
| `POST` | `/api/v1/translation` | Translate one utterance (local MT, cloud opt-in) |
| `POST` | `/api/v1/translation/batch` | Translate a batch in order |
| `GET` | `/api/v1/tts/voices` | Available Piper/cloud voices |
| `POST` | `/api/v1/tts/speak` | Streaming PCM16 speech |
| `GET`/`PUT` | `/api/v1/settings` | Effective runtime settings; live TTS hot-reload |
| `GET`/`POST` | `/api/v1/sessions` | List and create meeting sessions |
| `GET` | `/api/v1/sessions/{id}` | Session with bilingual pairs and report |
| `POST` | `/api/v1/sessions/{id}/end` | Close a recording session |
| `POST` | `/api/v1/sessions/{id}/segments` | Append a typed utterance |
| `GET`/`POST` | `/api/v1/sessions/{id}/report` | Read or generate the bilingual report |
| `GET` | `/api/v1/sessions/{id}/export` | Markdown export |
| `GET` | `/api/v1/progress` | Current build phase, percentage and summary |
| `PUT` | `/api/v1/progress` | Partial update; appends an audit entry |
| `GET` | `/api/v1/progress/reports` | Recent progress reports, newest first |
| `POST` | `/api/v1/orchestrator/chat` | Local orchestrator chat (reads/writes progress) |
| `GET` | `/docs` | OpenAPI UI |
| `GET` | `/openapi.json` | OpenAPI schema |

Adapters register at startup; missing engines or model weights mark that adapter unavailable but
never prevent the API from serving.

## In-App Orchestrator

The UI exposes an orchestrator panel (sparkle button in the header). It talks to
`POST /api/v1/orchestrator/chat`, which is served by a **local, deterministic agent** — no cloud
model, no network. It can report status, move the phase, set completion, and persist the TTS mode
or voice in SQLite so the choice survives a restart. A cloud-backed orchestrator can replace the
service later without changing the UI or the route.

Progress lives in the `progress` table; see
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#in-app-orchestrator) for the full flow.

## Development agents

`opencode.json` defines the specialized subagent team with per-agent model routing:

| Agent | Model | Focus |
|---|---|---|
| `architect` | `deepseek/deepseek-v4-pro` | Cross-cutting design and trade-offs |
| `audio-engineer` | `deepseek/deepseek-v4.1-flash` | WASAPI, VoiceMeeter/VB-Cable, latency |
| `stt-engineer` | `deepseek/deepseek-v4.1-flash` | faster-whisper, VAD, streaming partials |
| `translation-engineer` | `deepseek/deepseek-v4.1-flash` | Local MT adapter, context, batching |
| `tts-engineer` | `deepseek/deepseek-v4.1-flash` | Piper streaming, cloud clone, fallback |
| `backend-engineer` | `deepseek/deepseek-v4.1-flash` | FastAPI, registry, SQLAlchemy, config |
| `frontend-engineer` | `deepseek/deepseek-v4.1-flash` | React 19, shadcn/ui, layout, teleprompter |
| `qa-reviewer` | `deepseek/deepseek-v4-pro` | Tests, CPU budget, adapter boundaries |
| `database-engineer` | `opencode/nemotron-3.5-lightning-free` | SQLite schemas and persistence |
| `summarizer` | `opencode/nemotron-3.5-lightning-free` | Bilingual reports, action items |

`explore` stays on the cheap Nemotron model for read-only lookups.

## The adapter pattern

Each capability is an abstract class with a common lifecycle
(`descriptor → load → use → unload`):

- `STTAdapter` — batch `transcribe()` and streaming `stream()`
- `TranslationAdapter` — `translate()` and `translate_batch()`
- `TTSAdapter` — streaming `synthesize()` and `list_voices()`
- `AudioRouter` — device discovery, routing and a frame `pump()`

The API and UI depend on these contracts only. Swapping faster-whisper for another engine, or
Piper for a cloud voice, is a registry change — not a rewrite. See
[docs/ADAPTERS.md](docs/ADAPTERS.md).

## Hybrid TTS strategy

1. **Default — local Piper.** Fully offline, predictable latency, low CPU footprint.
2. **Opt-in — cloud cloning.** Only when the user selects a cloned voice; audio text leaves the
   machine only for synthesis. Credentials live in `apps/server/.env`.

The same `TTSAdapter` interface backs both, selected by `VOXLINK_TTS_MODE`.

## CPU-only constraint

The target hardware is a 2011 iMac with no usable GPU acceleration under Windows 10. Model
choices, thread counts and compute types are tuned for that reality:

- faster-whisper `tiny` / `small` / `medium` with `int8`
- short audio windows and partial hypotheses
- no model larger than what 4 CPU threads can sustain

See [docs/HARDWARE.md](docs/HARDWARE.md) for budgets, [docs/audio-setup.md](docs/audio-setup.md)
for AirPods/VoiceMeeter routing and [docs/ROADMAP.md](docs/ROADMAP.md) for the phase plan.

## Configuration

Runtime settings live in `apps/server/app/core/config.py` (`pydantic-settings`, `VOXLINK_`
prefix). User preferences for TTS mode and voice are stored in SQLite (`setting_overrides`) and
pushed into the live adapter without a restart — from the settings pane or from the orchestrator.

Key environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `VOXLINK_WHISPER_MODEL` | `small` | faster-whisper model (`tiny`/`base`/`small`/`medium`) |
| `VOXLINK_WHISPER_CPU_THREADS` | `4` | STT thread budget |
| `VOXLINK_CPU_THREADS` | `4` | global CPU budget shared by adapters |
| `VOXLINK_TTS_MODE` | `local` | `local` (Piper) or `cloud-clone` |
| `VOXLINK_PIPER_VOICE` | `en_US-amy-low` | local voice id |
| `VOXLINK_PRELOAD_MODELS` | `false` | Load heavy models at startup |
| `VOXLINK_MODELS_DIR` | `apps/server/models` | Model weights root |
| `VOXLINK_DATABASE_URL` | `sqlite:///./voxlink.db` | SQLite location |

`opencode.json` defines the development agent team (architect, audio/STT/translation/TTS
engineers, backend, frontend, database, summarizer, QA) with per-agent model routing.

## License

Personal project. Not published for redistribution.
