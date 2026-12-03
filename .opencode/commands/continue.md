---
description: Resume VoxLink work from the latest checkpoint (auto-starts OpenVorld)
agent: build
---

You are resuming the VoxLink project. Work autonomously and do not ask for confirmation.
$ARGUMENTS

## Step 1 — Load the latest checkpoint

Call `checkpoint_load` first. Treat the returned state as the source of truth for what is
already done, what is in progress, and what remains. If no checkpoint exists, call
`checkpoint_status` and continue with a fresh gap analysis.

## Step 2 — Ensure OpenVorld is running

Check whether the OpenVorld development dashboard is already listening on port 5185
(engine on 4329). Use the shell tool, for example:

```powershell
Get-NetTCPConnection -LocalPort 5185 -State Listen -ErrorAction SilentlyContinue
```

If nothing is listening, start it **in the background** (never block the session) with:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/openvorld.ps1
```

Start it with the shell tool's background mode, record that it was started, and continue
working while it boots. If `tools/OpenVorld` is missing, note it as a non-blocking issue and
keep going — OpenVorld is development tooling, never a build dependency.

## Step 3 — Read the Phase 4 specification

The target is Phase 4 of 4 (project complete). The full checklist is:

### 1. Audio & AI pipeline
- `AudioRouter` using WASAPI shared mode / loopback, VoiceMeeter / VB-Cable routing, and no
  TTS feedback loops.
- Silero VAD + `FasterWhisperAdapter` (int8, tiny/base, CPU).
- WebSocket endpoint streaming partial and final transcripts.
- `TranslationAdapter` (local MT default, cloud optional).
- `TTSAdapter`: streaming Piper (PCM16) + optional cloud cloning
  (`VOXLINK_TTS_MODE=cloud-clone`).
- In-App Orchestrator `setting_overrides` update the live TTS adapter immediately.

### 2. UI & teleprompter
- Mic meter, input device picker, live transcript view (partials and finals).
- Teleprompter: fuzzy matching, auto-scroll, highlight, time-budget warnings.
- Bilingual Report UI: side-by-side original/translated transcripts + Summarizer analysis.
- Final UI polish: glassmorphism, shadcn/ui, dark/light mode, Orchestrator chat panel.

### 3. Testing & packaging
- qa-reviewer verifies CPU RAM usage < 3 GB.
- Database saves bilingual transcripts and reports.
- Tauri sidecar packaging instructions.
- Full test suite passes.

## Step 4 — Gap analysis against the current codebase

Inspect the repository (`apps/server`, `apps/web`, `packages/shared`, `apps/desktop`, `docs`)
and compare it with the checklist above. For every item decide: **done**, **partial** or
**missing**, and cite the files you checked. Do not redo work that is already complete.
Write the gap list down before editing anything.

## Step 5 — Execute only the missing or incomplete work

Delegate to the right specialist subagents (`audio-engineer`, `stt-engineer`,
`translation-engineer`, `tts-engineer`, `frontend-engineer`, `backend-engineer`,
`database-engineer`, `qa-reviewer`) via `team_spawn` where it helps, or do small focused
changes directly. Rules that always apply:

- Keep the adapter boundary intact; routes and UI never import concrete engines.
- CPU-only: int8/float32, bounded threads, no GPU or multi-GB downloads.
- Cloud is opt-in only; never send meeting audio off-device without an explicit mode.
- Every change needs a test that runs offline without model weights.
- Run `npm run typecheck`, `npm run build`, `.\.venv\Scripts\python.exe -m pytest apps/server/tests -q`
  and `.\.venv\Scripts\python.exe -m ruff check apps/server` before declaring an item done.
- Update `README.md`, `docs/ROADMAP.md` and the relevant `docs/` file when behaviour changes.

## Step 6 — Verify, commit and checkpoint

1. Confirm the full test suite and production build pass.
2. Commit with a conventional message, for example
   `feat(core): complete pipeline, UI, teleprompter, and automatic continue workflow`,
   and push if a remote is configured.
3. Call `checkpoint_save` with the updated state:
   - `status`: `"completed"` only when every Phase 4 item is done, otherwise `"in_progress"`
   - `done`: what was completed in this run
   - `next`: the exact remaining work, file by file
   - `blockers`: anything that could not be finished and why
   - `promise`: `<promise>DONE</promise>` only when Phase 4 is fully complete

## Step 7 — Report

End with a short report: checkpoint status, gap analysis result, what changed, test/build
results, and what (if anything) remains. If interrupted, this command will pick up from the
checkpoint next time.
