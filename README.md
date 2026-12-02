# VoxLink

Real-time speech-to-speech translation and meeting assistant, built for personal use on
**Windows 10** — targeting an iMac 2011 with **CPU-only inference**.

> **Status: Phase 1 of 4 — repository foundation.**
> The monorepo, adapter contracts, health endpoint, React/Tauri shell and design system are in
> place. Audio capture, model inference and meeting reports are intentionally not implemented yet.

---

## What this project will do

- Capture microphone and system audio (loopback) during calls and meetings.
- Transcribe speech locally with **faster-whisper** (CTranslate2, int8, CPU).
- Translate each utterance into the target language.
- Speak the translation with **Piper** locally, or optionally with a cloud voice-cloning API.
- Keep a transcript, then generate meeting notes, decisions and action items.
- Show everything in a Tauri 2 desktop app backed by a local FastAPI service.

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
├── docs/                   # Architecture, adapters, hardware, roadmap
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
npm run tauri:build    # MSI/NSIS installer in apps/desktop/src-tauri/target/release/bundle
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Vite dev server for `apps/web` |
| `npm run dev:desktop` | Tauri dev window (builds/runs the Rust shell) |
| `npm run build` | Typecheck + production build of the React app |
| `npm run typecheck` | TypeScript project references for web + shared |
| `npm run server` | FastAPI with reload on port 8000 |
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
| `GET` | `/api/v1/progress` | Current build phase, percentage and summary |
| `PUT` | `/api/v1/progress` | Partial update; appends an audit entry |
| `GET` | `/api/v1/progress/reports` | Recent progress reports, newest first |
| `POST` | `/api/v1/orchestrator/chat` | Local orchestrator chat (reads/writes progress) |
| `GET` | `/docs` | OpenAPI UI |
| `GET` | `/openapi.json` | OpenAPI schema |

Phase 1 registers **zero** adapters; a healthy response with empty adapter lists is expected.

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

See [docs/HARDWARE.md](docs/HARDWARE.md) for budgets and [docs/ROADMAP.md](docs/ROADMAP.md) for
the phase plan.

## Configuration

`opencode.json` defines a `deepseek` provider alias (backed by the OpenCode provider catalog)
and sets `deepseek/deepseek-v4.1-flash` as the default model for orchestration and heavy coding.
Sub-agents are intentionally not defined yet.

## License

Personal project. Not published for redistribution.
