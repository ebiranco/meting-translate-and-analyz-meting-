# Roadmap

Four phases. Each phase must leave the repo buildable, tested and documented.

## Phase 1 — Foundation (complete)

- [x] Monorepo: `apps/desktop`, `apps/web`, `apps/server`, `packages/shared`
- [x] FastAPI app factory, settings, SQLAlchemy session plumbing
- [x] Abstract `STTAdapter`, `TranslationAdapter`, `TTSAdapter`, `AudioRouter`
- [x] Adapter registry + `/api/v1/health`
- [x] React 19 + Vite + Tailwind CSS 4 + shadcn/ui
- [x] Two-pane layout (translation view + settings pane)
- [x] Tauri 2 shell pointing at Vite and the React build
- [x] `opencode.json` provider aliases and default model
- [x] `AGENTS.md`, README, architecture/adapters/hardware docs
- [x] Backend tests, typecheck and production build passing

**Exit criteria:** `npm run check` passes; app runs in browser; Tauri config validates.

## Phase 2 — Audio in, text out (complete)

- [x] `AudioRouter` implementation (WASAPI shared mode, loopback, device enumeration)
- [x] Ring buffer + VAD + utterance segmentation (`SileroVad` with RMS fallback)
- [x] `FasterWhisperAdapter` with lazy model loading and `VOXLINK_MODELS_DIR`
- [x] Streaming WebSocket (`/api/v1/stt/stream`) for partial and final segments
- [x] Mic level meter and input-device picker in the UI
- [x] Health endpoint reports registered adapters
- [x] Tests with fake audio devices and fake models (no weights, no network)

**Exit criteria:** speak into the mic, see partial and final transcript in the UI.

## Phase 3 — Live translation + speech out (complete)

- [x] `TranslationAdapter` implementation (local MT, CPU-friendly, offline table + cloud opt-in)
- [x] `PiperAdapter` streaming PCM16 synthesis
- [x] Cloud voice-cloning adapter behind `VOXLINK_TTS_MODE=cloud-clone` with Piper fallback
- [x] Language auto-detect (whisper) and target-language selection in the UI
- [x] Latency instrumentation hooks (`latency_ms` on translation results)
- [x] Runtime settings bridge: SQLite overrides hot-reload the live TTS adapter

**Exit criteria:** end-to-end speech → translated speech on the target hardware.

## Phase 4 — Meetings, reports, packaging (complete)

- [x] Persist sessions, segments, translations (`meeting_sessions`, `transcript_segments`,
      `translations`)
- [x] Meeting report generation (summary, decisions, action items)
- [x] Session history, bilingual report UI and Markdown export
- [x] Teleprompter with script upload, fuzzy matching, auto-scroll and time-budget warnings
- [x] Tauri sidecar: PyInstaller build script, `externalBin` and supervised lifecycle
- [x] App icons and MSI/NSIS bundle configuration
- [x] UI polish: glassmorphism, dark/light themes, shadcn/ui primitives
- [x] Full test suite and production build passing

**Exit criteria:** `npm run check` passes, the sidecar builds, and a full meeting can be recorded,
translated, reported and exported offline.

## Post-MVP audio hardening (complete)

- [x] Browser input/output device pickers with persisted selections
- [x] Output routing through `HTMLMediaElement.setSinkId()` for AirPods/Bluetooth
- [x] Routing test tone, Original/Translated mix sliders and live output meter
- [x] Diagnostics view: microphone record/playback, isolated STT, isolated TTS
- [x] `GET /api/v1/diagnostics` and `POST /api/v1/diagnostics/stt`
- [x] VoiceMeeter / VB-Audio detection with 48 kHz lock reporting
- [x] AirPods + VoiceMeeter Banana guide (`docs/audio-setup.md`)

## Deferred (explicitly out of this release)

- [ ] Barge-in / ducking of system audio during TTS playback
- [ ] Auto-start and tray behaviour
- [ ] Backup / delete of local meeting data from the UI
- [ ] Live speaker diarization

## Tooling & orchestration (development, not shipped)

- [x] Project skills (`dev-references`, `audio-routing`, `adapter-pattern`)
- [x] Multi-model plugin, MCP servers and OpenVorld monitoring harness
- [x] 10-agent team with per-agent model routing in `opencode.json`
- [x] `progress` / `progress_reports` / `setting_overrides` tables
- [x] Local In-App Orchestrator service, REST routes and dashboard chat panel
- [x] Wire orchestrator preferences into adapter loading (runtime settings bridge)
- [ ] Swap the deterministic orchestrator for a local LLM behind the same contract

## Out of scope (for now)

- Multi-user accounts, cloud sync, collaboration
- Mobile clients
- GPU acceleration
- Real-time diarization on CPU during live translation
- Public API exposure
