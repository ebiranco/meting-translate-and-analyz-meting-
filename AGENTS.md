# AGENTS.md

Instructions for AI agents working in the VoxLink repository. Read this before changing code.

## 1. What this project is

VoxLink is a **personal-use**, local-first, real-time speech-to-speech translation and meeting
assistant for **Windows 10**, running on **CPU only** (target: iMac 2011 hardware). It captures
microphone and system audio, transcribes with faster-whisper, translates, speaks the translation
with Piper or an opt-in cloud voice, and produces meeting notes.

Monorepo layout:

```
apps/desktop   Tauri 2 Rust shell (thin wrapper; no business logic)
apps/web       React 19 + TypeScript + Vite + Tailwind CSS 4 + shadcn/ui
apps/server    FastAPI + Pydantic + SQLAlchemy; owns all audio/ML orchestration
packages/shared  Shared TypeScript types, constants, adapter interfaces
docs           Architecture, adapter guide, hardware budget, roadmap
scripts        PowerShell setup/dev/check helpers
```

## 2. Architecture rules

- The **backend is the source of truth** for domain models and processing. The frontend never
  loads models and never talks to model runtimes directly.
- The **Tauri shell is disposable**: it must stay a thin wrapper around `apps/web`. Do not put
  audio, ML or persistence logic in Rust unless there is no viable alternative.
- The web app must remain runnable in a normal browser via `npm run dev`; Tauri-specific APIs
  must be optional and guarded.
- The API is versioned under `/api/v1`. Health endpoints are available at both `/api/v1/health`
  and `/health`.
- Keep `packages/shared/src/types.ts` and `apps/server/app/domain/models.py` in sync. The Python
  models are authoritative for payload shapes.
- Update `README.md` and the relevant `docs/` file when changing architecture, scripts, ports or
  configuration keys.

## 3. Adapter pattern (non-negotiable)

All capabilities are expressed as adapters in `apps/server/app/adapters/`:

| Interface | Responsibility | Planned implementation |
|---|---|---|
| `STTAdapter` | `transcribe()`, streaming `stream()` | faster-whisper (CTranslate2, int8, CPU) |
| `TranslationAdapter` | `translate()`, `translate_batch()` | local MT model; cloud optional |
| `TTSAdapter` | streaming `synthesize()`, `list_voices()` | Piper local; cloud cloning opt-in |
| `AudioRouter` | device discovery, `start_route()`, `stop_route()`, `pump()` | WASAPI + loopback |

Rules:

1. The application layer depends **only** on the abstract interfaces. Never import a concrete
   engine from API routes, services or the UI.
2. Register concrete adapters in `AdapterRegistry` during the FastAPI lifespan
   (`app/main.py`). Do not use module-level globals or import-time side effects.
3. Adapters must implement the full lifecycle: `load()` allocates resources, `unload()` releases
   them and must tolerate being called twice or before `load()`.
4. Heavy/blocking inference must not block the event loop. Use a worker thread or process and
   keep the async interface intact.
5. Adapters must be safe to run with no network. A missing cloud credential degrades that
   adapter only; it must never prevent the app from starting.
6. Add tests for every new adapter using a fake/stub model; do not require real model weights in
   CI.

## 4. CPU-only constraint

The target machine has no usable GPU. This is a hard design constraint:

- Never assume CUDA, Vulkan, Metal or `float16` support. Default to `int8` / `float32` on CPU.
- Keep model choices inside the budget documented in `docs/HARDWARE.md`:
  faster-whisper `tiny`/`small`/`medium`, Piper low/medium voices.
- Bound concurrency. Whisper and Piper must not both grab every core; default budgets are
  4 threads for STT and 1–2 for TTS, configurable through `VOXLINK_*` settings.
- Prefer streaming and short chunks over large batch jobs. First-audio latency matters more than
  maximum throughput.
- Do not add dependencies that require a GPU runtime or a multi-gigabyte download at install time.
- Measure before optimizing. If a change needs more than the documented memory budget, propose it
  in `docs/HARDWARE.md` first.

## 5. Hybrid TTS strategy

- **Local Piper is the default and must always work offline.** No per-utterance network calls.
- **Cloud voice cloning is opt-in**, selected per session via `VOXLINK_TTS_MODE=cloud-clone` or
  the UI. It is the only path allowed to send text/audio off-device.
- Both implementations satisfy `TTSAdapter` and stream PCM16 chunks.
- Credentials come from environment variables (`.env`, never committed). Never log API keys,
  voice samples or synthesized audio.
- If the cloud provider fails or is unconfigured, fall back to Piper and surface a non-fatal
  warning to the UI. Do not silently send data to a different provider.

## 6. Frontend conventions

- React 19 function components, TypeScript strict mode, no `any` without justification.
- Tailwind CSS 4 utility classes; shadcn/ui components live in `apps/web/src/components/ui`.
  Add new primitives with the shadcn CLI or copy the canonical implementation, then adapt tokens.
- Use the `cn()` helper from `@/lib/utils`. Use CSS variables from `src/index.css`; do not
  hard-code colors that bypass the theme.
- State: local `useState` first, extract a hook when shared, add a store only when justified.
- All network calls go through `apps/web/src/lib/api.ts`.
- Keep the two-pane layout (`TranslationPane` + `SettingsPane`) responsive; the settings pane may
  collapse below `xl` but the translation view must remain usable.
- Accessibility: every icon-only button needs `aria-label`; toggle controls need labels.

## 7. Backend conventions

- Python 3.11+ syntax, 4-space indentation, 100-character lines, `ruff check` and `ruff format`.
- Pydantic v2 models for all request/response payloads; no raw dicts across module boundaries.
- Configuration belongs in `app/core/config.py` (`pydantic-settings`, `VOXLINK_` prefix). Never
  read `os.environ` directly in adapters.
- Use `session_scope()` from `app/db/session.py` for database work.
- Tests live in `apps/server/tests`, use `TestClient`/`pytest-asyncio`, and must pass without
  model weights or network access.

## 8. Commands

```powershell
npm install                              # JS workspace deps
npm start                                # one-click: checks, installs, runs API + UI
npm run dev                              # Vite (web)
npm run build                            # typecheck + production build
npm run typecheck                        # tsc project references
npm run server                           # FastAPI on 127.0.0.1:8000
npm run check                            # typecheck + pytest
.\.venv\Scripts\python.exe -m pytest apps/server/tests -q
.\.venv\Scripts\python.exe -m ruff check apps/server
npm run tauri:dev                        # desktop shell (needs Rust)
```

## 9. Guardrails

- Do not commit `.env`, model weights (`models/`), audio recordings, databases or build output.
- Do not add telemetry, analytics or crash reporting. This is a personal, local-first tool.
- Do not silently raise resource usage: no always-on background model loading without a config
  flag.
- Do not implement cloud calls that transmit meeting audio unless the user explicitly enabled the
  relevant mode; document any new egress in `docs/ARCHITECTURE.md`.
- Do not rename public API paths or shared type fields without updating both sides and the docs.
- Prefer small, focused changes. Keep the adapter boundary intact even when a shortcut is tempting.

## 10. Current phase

**Phase 4 complete: pipeline, reports and packaging.** Audio routing, Silero VAD + faster-whisper,
streaming transcripts, local/cloud translation, hybrid Piper/cloud TTS, the teleprompter,
bilingual reports, SQLite persistence and the Tauri sidecar are implemented. Tests run offline
without model weights. Deferred work (barge-in/ducking, tray/auto-start, UI backup/delete and live
diarization) is listed in `docs/ROADMAP.md`.

When resuming work, run the `continue` command: it loads the latest checkpoint, starts OpenVorld
when needed, re-runs the gap analysis and only implements what is still missing.
