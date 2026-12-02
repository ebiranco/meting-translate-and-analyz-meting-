# Roadmap

Four phases. Each phase must leave the repo buildable, tested and documented.

## Phase 1 — Foundation (current, complete)

- [x] Monorepo: `apps/desktop`, `apps/web`, `apps/server`, `packages/shared`
- [x] FastAPI app factory, settings, SQLAlchemy session plumbing
- [x] Abstract `STTAdapter`, `TranslationAdapter`, `TTSAdapter`, `AudioRouter`
- [x] Adapter registry + `/api/v1/health`
- [x] React 19 + Vite + Tailwind CSS 4 + shadcn/ui
- [x] Two-pane layout (translation view + settings placeholder)
- [x] Tauri 2 shell pointing at Vite and the React build
- [x] `opencode.json` provider aliases and default model
- [x] `AGENTS.md`, README, architecture/adapters/hardware docs
- [x] Backend tests, typecheck and production build passing

**Exit criteria:** `npm run check` passes; app runs in browser; Tauri config validates.

## Phase 2 — Audio in, text out

- [ ] `AudioRouter` implementation (WASAPI shared mode, loopback, device enumeration)
- [ ] Ring buffer + VAD + utterance segmentation
- [ ] `FasterWhisperAdapter` with model download/verification script
- [ ] Streaming endpoint (WebSocket) for partial and final segments
- [ ] Mic level meter and input-device picker in the UI
- [ ] Health endpoint reports loaded adapter + model info
- [ ] Tests with a fake audio source and tiny whisper model fixture

**Exit criteria:** speak into the mic, see partial and final transcript in the UI under 2 s.

## Phase 3 — Live translation + speech out

- [ ] `TranslationAdapter` implementation (local MT, CPU-friendly)
- [ ] `PiperAdapter` streaming PCM16 synthesis
- [ ] Cloud voice-cloning adapter behind `VOXLINK_TTS_MODE=cloud-clone`
- [ ] Barge-in / ducking behavior for simultaneous speech
- [ ] Language auto-detect and per-speaker routing
- [ ] Latency instrumentation and a `docs/LATENCY.md` report

**Exit criteria:** end-to-end speech → translated speech under 2.5 s p50 on target hardware.

## Phase 4 — Meetings, reports, packaging

- [ ] Persist sessions, segments, translations
- [ ] Meeting report generation (summary, decisions, action items)
- [ ] Session history and export (Markdown)
- [ ] Tauri sidecar: bundle and supervise the Python backend
- [ ] MSI/NSIS installer, app icons, first-run setup
- [ ] Optional auto-start and tray behavior
- [ ] Backup/export/delete of local meeting data

**Exit criteria:** install the MSI on a clean Windows 10 VM, run a full meeting offline, export
notes.

## Tooling & orchestration (development, not shipped)

- [x] Project skills (`dev-references`, `audio-routing`, `adapter-pattern`)
- [x] Multi-model plugin, MCP servers and OpenVorld monitoring harness
- [x] 10-agent team with per-agent model routing in `opencode.json`
- [x] `progress` / `progress_reports` / `setting_overrides` tables
- [x] Local In-App Orchestrator service, REST routes and dashboard chat panel
- [ ] Swap the deterministic orchestrator for a local LLM behind the same contract
- [ ] Wire orchestrator preferences into adapter loading once adapters exist

## Out of scope (for now)

- Multi-user accounts, cloud sync, collaboration
- Mobile clients
- GPU acceleration
- Real-time diarization on CPU during live translation
- Public API exposure
