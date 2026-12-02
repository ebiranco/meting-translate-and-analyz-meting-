---
name: Dev References
description: VoxLink coding standards, repository layout, commands, and review checklist. Use before writing or reviewing code in this repository, or when unsure where a change belongs.
---

# VoxLink development references

VoxLink is a personal, local-first, CPU-only speech-to-speech translation and meeting
assistant for Windows 10. Read `AGENTS.md` first; it is the binding contract. This skill is
the quick reference that points at the authoritative documents.

## Where things live

| Area | Path | Rule |
|---|---|---|
| Tauri shell | `apps/desktop` | Thin wrapper only. No audio, ML, or persistence logic in Rust. |
| Web UI | `apps/web` | React 19, TS strict, Tailwind 4, shadcn/ui in `src/components/ui`. |
| API + orchestration | `apps/server` | FastAPI owns all domain models and processing. |
| Shared types | `packages/shared/src` | Mirror `apps/server/app/domain/models.py`; Python is authoritative. |
| Adapters | `apps/server/app/adapters` | Only abstract interfaces are imported by routes/services. |
| Docs | `docs/` | Architecture, adapters, hardware budget, roadmap. |

## Commands

```powershell
npm run dev          # Vite web app (browser-safe)
npm run build        # typecheck + production build
npm run typecheck    # tsc project references
npm run server       # FastAPI on 127.0.0.1:8000
npm run check        # typecheck + pytest
.\.venv\Scripts\python.exe -m pytest apps/server/tests -q
.\.venv\Scripts\python.exe -m ruff check apps/server
```

Run `npm run check` before claiming a backend change works. Do not report success from a
partial run.

## Backend standards

- Python 3.11+, 4-space indent, 100-character lines, `ruff check` + `ruff format`.
- Pydantic v2 models for every request/response payload. No raw dicts across module boundaries.
- Configuration only through `app/core/config.py` (`pydantic-settings`, `VOXLINK_` prefix).
  Never read `os.environ` inside an adapter.
- Database work goes through `session_scope()` from `app/db/session.py`.
- Adapters are registered in `AdapterRegistry` during the FastAPI lifespan. No module-level
  globals and no import-time side effects.
- Blocking inference runs in a worker thread/process; the async interface must stay intact.

## Frontend standards

- React 19 function components, TypeScript strict. No `any` without a written justification.
- Use `cn()` from `@/lib/utils` and CSS variables from `src/index.css`. Do not hard-code colors
  that bypass the theme.
- All network calls go through `apps/web/src/lib/api.ts`.
- Keep the two-pane layout responsive: `TranslationPane` + `SettingsPane`; settings may collapse
  below `xl`, translation must stay usable.
- Every icon-only button needs `aria-label`; toggle controls need labels.

## Hard constraints

1. **CPU only.** No CUDA, Vulkan, Metal, or `float16` assumptions. Default to `int8`/`float32`.
2. **Stay inside the hardware budget** in `docs/HARDWARE.md`. Do not run Whisper `medium` plus a
   large translation model on an 8 GB machine.
3. **Bound concurrency.** STT and TTS share a thread budget; never let both take every core.
4. **Offline by default.** Local Piper must always work with no network. Cloud voice cloning is
   opt-in per session and is the only path allowed to send text/audio off-device.
5. **No telemetry, analytics, or crash reporting.** Ever.
6. **Never commit** `.env`, model weights (`models/`), audio recordings, databases, or build output.
7. **No silent egress.** Any new network call that can carry meeting audio must be documented in
   `docs/ARCHITECTURE.md` and gated behind an explicit setting.

## Review checklist

- [ ] Change sits in the correct layer (UI vs service vs adapter).
- [ ] No concrete engine imported outside `app/adapters/` and `main.py`.
- [ ] `load()`/`unload()` remain idempotent and safe before load.
- [ ] Public API paths and shared type fields stay in sync on both sides.
- [ ] Tests run without model weights or network access.
- [ ] README/docs updated if scripts, ports, config keys, or architecture changed.
- [ ] `tools/` is never imported by application code or bundled into the Tauri build.

## Style

Match the surrounding file. Prefer small, focused diffs over broad rewrites. When a shortcut
would break the adapter boundary, stop and fix the boundary instead.
