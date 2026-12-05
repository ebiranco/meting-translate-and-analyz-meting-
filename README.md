<div align="center">
  <pre>
                ##############
           ######     ##     ######
        #### ##       ##       ## ####
      ###   ##        ##        ##   ###
    ###    ##         ##         ##    ###
   ########################################
  ##      ##          ##          ##      ##
 ###     ##           ##           ##     ###
 ##      ##           ##           ##      ##
 ##      ##           ##           ##      ##
 ##      ##           ##           ##      ##
 ##      ##           ##           ##      ##
 ###     ##           ##           ##     ###
  ##      ##          ##          ##      ##
   ########################################
    ###    ##         ##         ##    ###
      ###   ##        ##        ##   ###
        #### ##       ##       ## ####
           ######     ##     ######
                ##############
  </pre>
  <h3><b>EBIRANCO</b></h3>
</div>

---

<h1 align="center">VoxLink</h1>

<p align="center">
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black&style=flat-square">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white&style=flat-square">
  <img alt="Tauri" src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white&style=flat-square">
  <img alt="Python" src="https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white&style=flat-square">
  <img alt="Windows" src="https://img.shields.io/badge/Windows-10-0078D6?logo=windows&logoColor=white&style=flat-square">
  <img alt="CPU only" src="https://img.shields.io/badge/inference-CPU--only-lightgrey?style=flat-square">
  <img alt="Status" src="https://img.shields.io/badge/status-phase%204%20complete-brightgreen?style=flat-square">
</p>

<p align="center"><i>Real-time speech ⇄ translation ⇄ voice — local-first, CPU-only, private by default.</i></p>

> **Status:** Phase 4 of 4 complete. Microphone and system capture, streaming transcription,
> translation, synthesized speech, the teleprompter, bilingual reports and the packaged desktop
> app are all implemented. Heavy models load lazily, and every engine degrades gracefully when its
> weights or credentials are missing.

---

## 🎯 Elevator Pitch

**VoxLink turns any meeting into a bilingual conversation.** It listens to your microphone and
your meeting audio at the same time, transcribes speech locally with faster-whisper, translates
each sentence in real time, and speaks the result in a natural voice — Piper by default, or an
opt-in cloned cloud voice. Everything that can run on your machine does: only the optional voice
cloning path ever sends text off-device. Built for an iMac 2011 running Windows 10 with **no GPU**,
it is tuned for short windows, `int8` inference and a strict CPU budget rather than raw throughput.

---

## ✨ Key Features

| | Feature | What you get |
|---|---|---|
| 🌍 | **Real-time bidirectional translation with subtitles** | Live partial and final transcripts for mic + system audio, translated line by line and rendered as an always-readable caption stream. |
| 🎙️ | **Voice cloning & text-to-speech** | Piper runs fully offline on CPU; cloud voice cloning is an explicit, per-session opt-in that falls back to Piper if unavailable. |
| 🧭 | **In-App Orchestrator chat & progress tracking** | A deterministic local agent that reports status, moves the build phase, records completion and persists preferences — no cloud model, no network. |
| 📜 | **Teleprompter with fuzzy matching** | Speak from a script while VoxLink tracks your position with fuzzy matching, highlights the next line and warns when you are running out of time. |
| 🪟 | **Floating presentation widget** | A transparent, always-on-top companion over any call: translated subtitles, section countdown, key points and play/pause + prev/next controls that stay in sync with the teleprompter. |
| 🧾 | **Bilingual post-meeting reports** | Transcripts, decisions and action items summarized into a readable report in both languages, stored in SQLite and exportable as Markdown. |
| 🔊 | **Audio routing with VoiceMeeter / VB-Cable** | Device discovery, loopback capture, feedback-loop guards and a 48 kHz / Hands-Free check for AirPods and virtual cables. |

Everything local works with **no network**. Cloud translation and cloud voice cloning are optional
adapters, selected per session — never required, never silently enabled.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Desktop shell** | [Tauri 2](https://tauri.app) (Rust) — a thin, replaceable wrapper around the web UI |
| **Frontend** | [React 19](https://react.dev) · TypeScript (strict) · Vite 6 · Tailwind CSS 4 · shadcn/ui |
| **Backend** | [FastAPI](https://fastapi.tiangolo.com) · Pydantic v2 · Uvicorn (loopback only, `127.0.0.1:8000`) |
| **Speech-to-text** | [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (CTranslate2, `int8`, CPU) with Silero VAD |
| **Text-to-speech** | [Piper](https://github.com/rhasspy/piper) (local, streaming PCM16) · opt-in cloud cloning |
| **Storage** | SQLite via SQLAlchemy 2 (sessions, segments, reports, progress, settings) |
| **Audio I/O** | WASAPI through `sounddevice`, plus browser `getUserMedia` / `setSinkId` |

---

## 🚀 Quick Start (One-Click Run)

> [!TIP]
> On a fresh Windows 10 machine you only need **Python 3.11+** and **Node.js 20.19+** installed.
> Everything else is handled for you.

```powershell
git clone https://github.com/ebiranco/meting-translate-and-analyz-meting-.git
cd "meting-translate-and-analyz-meting-"
npm start
```

`npm start` is a thin alias for `scripts/run-app.ps1`, which will:

1. ✅ Verify Python and Node.js, with download links if either is missing.
2. 🐍 Create `.venv` and install `apps/server/requirements.txt` on first run.
3. 📦 Run `npm install` when `node_modules` is absent.
4. 🖥️ Start the FastAPI backend in its own **“VoxLink API (uvicorn)”** window.
5. ⚡ Start the Vite frontend in a **“VoxLink UI (Vite)”** window.
6. 🌐 Open <http://127.0.0.1:5173> in your browser after 5 seconds.
7. 🎉 Print a success banner with both URLs and stop instructions.

Equivalent direct command:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/run-app.ps1
```

| Option | Effect |
|---|---|
| `-NoBrowser` | Start the services without launching a browser |
| `-SkipInstall` | Start only; never create the venv or run `npm install` |

**To stop VoxLink, close both PowerShell windows.** Closing only the browser tab leaves the
servers running.

> [!NOTE]
> The first transcription downloads the Whisper model (several hundred MB) and can take a few
> minutes. Later launches are fast. Model weights are never committed to the repository.

---

## ⚙️ Manual Setup (Crucial)

> [!IMPORTANT]
> **VoxLink’s audio routing cannot be fully automated.** VoiceMeeter, VB-Audio Cable and the
> AirPods Bluetooth profile require Administrator installers, a reboot and GUI-only settings that
> scripts and AI agents cannot drive. Follow the step-by-step guide:
>
> ### 👉 **[docs/MANUAL-SETUP.md](docs/MANUAL-SETUP.md)**

The short version:

| Step | Action |
|---|---|
| **1. Install drivers** | Install [VoiceMeeter Banana](https://vb-audio.com/Voicemeeter/banana.htm) and [VB-Audio Virtual Cable](https://vb-audio.com/Cable/) **as Administrator**, then reboot. |
| **2. Disable HFP** | In **Control Panel → Devices and Printers → AirPods → Properties → Services**, uncheck *Handsfree Telephony*; disable the Hands-Free endpoint in **Device Manager** if it persists. This keeps AirPods on A2DP instead of telephone-quality audio. |
| **3. Lock 48 kHz** | Set every Windows playback/recording endpoint to `16 bit, 48000 Hz`, then set VoiceMeeter’s **Preferred Main SampleRate** to `48000` and restart its audio engine. |
| **4. Route in VoiceMeeter** | Set **A1 = WDM** output (your headphones/AirPods), hardware input = your microphone, and use strips 4/5 (VAIO/AUX) for meeting audio and translated speech. Enable **B1** only when a meeting app needs the translation as its microphone. |
| **5. Select devices in VoxLink** | **Settings → Devices**: Input = your microphone, Output = `VoiceMeeter Input`, Loopback = `CABLE Output` (configured in `apps/server/.env`). |

Deeper detail — three routing plans, the `CABLE Input` vs `CABLE Output` naming trap, feedback
loops and a full troubleshooting table — lives in
**[docs/audio-setup.md](docs/audio-setup.md)**.

---

## 📖 Usage

### 🩺 Diagnostics — test everything before a call

Open the **Diagnostics** view. Nothing here creates a meeting session, a transcript or a database
row, so it is safe to run while Teams/Zoom is already open.

- **Microphone test** — records 3 seconds and plays it back through the selected output.
- **STT test** — records a phrase, sends the PCM16 buffer to the active speech-to-text adapter and
  shows the recognized text with latency.
- **TTS test** — type a sentence, synthesize it and hear it through the chosen device.
- **Check VoiceMeeter status** — cross-checks browser labels and the backend WASAPI inventory,
  then reports the driver, the 48 kHz lock and any active Hands-Free endpoint.

### 📜 Teleprompter — stay on script

Switch to **Teleprompter**, paste your script or upload a **PDF, Word (.docx), Markdown or TXT**
deck, and start speaking. VoxLink splits the document into sections with individual time budgets,
follows along with fuzzy matching, highlights the current section, dims what you have already
said and warns when you fall behind. Bullet points from the source become key-point reminders,
and any point you have not covered yet is surfaced in the floating widget.

### 🧭 In-App Orchestrator — chat with the project

Click the ✨ sparkle button in the header. The orchestrator is a **local, deterministic agent**
served by `POST /api/v1/orchestrator/chat`. Ask for status, move the phase, mark work complete or
change the TTS mode and voice — changes are persisted in SQLite and survive a restart. It never
contacts a cloud model. A cloud-backed orchestrator can replace the service later without changing
the UI or the route.

### 🎧 Live — the main workflow

Open **Live**, press start and speak. Partial transcripts appear immediately, finals are
translated and spoken, and the two-pane layout keeps the caption stream readable while the
settings pane collapses on narrow screens. When the meeting ends, generate the bilingual report
from the **Report** view.

### 🪟 Floating Widget (Meeting Companion)

Press the **Floating widget** button in the header — the vivid gradient pill beside the status
badge. In the desktop build it opens a frameless, transparent, always-on-top **presentation
companion**; in a plain browser the same view opens as a popup preview (allow popups if prompted).

| | Feature | What you get |
|---|---|---|
| 🎯 | **Top-center overlay** | Sits above Zoom, Meet or Teams so you can keep eye contact with the camera instead of reading a second monitor. |
| 💬 | **Real-time translated subtitles** | Mirrors the latest translated line, with the original underneath, in the correct script direction (Persian/Arabic RTL included). |
| ⏯️ | **Teleprompter controls on the widget** | Play/Pause the section timer and auto-scroll, and jump **Prev / Next topic** without switching back to the main window. The main teleprompter advances with you. |
| ⏱️ | **Time budget and key points** | A prominent countdown for the current section (`1:35`) plus the key points you have not covered yet, so you always know what to say next. |
| 🎛️ | **Customizable appearance** | **Settings → Widget**: font size (Small / Medium / Large), opacity 50–100 %, and toggles for the time budget and key points. Changes apply to the widget in real time and are stored per device. |
| 🖱️ | **Drag to place** | Drag the header strip to move the window; it stays always-on-top above the call. |

> [!NOTE]
> The widget is a separate window, so it communicates over a small `BroadcastChannel` bus
> (`apps/web/src/lib/widget-bus.ts`, `widget-prefs.ts`): snapshots travel one way and transport
> intents (play/pause, prev/next) travel back. No audio or model state crosses that boundary.

### Bilingual interface and local/cloud modes

The globe button switches the whole interface between English (LTR) and Persian (RTL), with the
Vazirmatn typeface and a mirrored layout. The **Modes** tab chooses where each capability runs
(local CPU or a configured cloud API); the header badge follows those switches. Mode choices are
persisted; key material is not - keys live in the process environment and are used only for
connection tests.

---

## 🏗️ Architecture

```
┌───────────────────────────── Tauri 2 shell (Rust) ─────────────────────────────┐
│                                                                                │
│   apps/web — React 19 + TypeScript + Vite + Tailwind + shadcn/ui                │
│        │  HTTP / WebSocket (127.0.0.1:8000)                                     │
│        ▼                                                                        │
│   apps/server — FastAPI                                                         │
│        ├── STTAdapter         → faster-whisper (local, CPU)                     │
│        ├── TranslationAdapter → local MT (cloud optional)                       │
│        ├── TTSAdapter         → Piper (local) + cloud cloning (opt-in)          │
│        └── AudioRouter        → WASAPI capture / loopback / virtual cable       │
│                                                                                │
└────────────────────────────────────────────────────────────────────────────────┘
```

The backend is the source of truth for domain models and processing; the UI never loads models.
The browser-only workflow (`npm run dev`) is fully supported — Tauri wraps the same build and adds
nothing but a native window and sidecar lifecycle.

### Repository layout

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
├── scripts/                # run-app, setup, dev, check, sidecar, icons, openvorld
├── tools/                  # OpenVorld dev harness — gitignored, never bundled
├── .opencode/              # Project skills for AI agents (dev-only)
├── AGENTS.md               # Instructions for AI agents working in this repo
└── README.md
```

### Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | 20.19+ (24 LTS tested) | npm workspaces |
| Python | 3.11 / 3.12 (3.13 tested for the API) | `piper-tts` wheels lag behind 3.13 |
| Rust | 1.77.2+ | Only needed to build the Tauri shell |
| WebView2 | Evergreen | Preinstalled on most Windows 10 systems |
| Visual C++ Build Tools | optional | Needed by some Python wheels |

No GPU, CUDA or Vulkan runtime is expected or used.

---

## 🧰 Scripts

| Command | Description |
|---|---|
| `npm start` | One-click launcher: checks, installs, runs API + UI, opens the browser |
| `npm run dev` | Vite dev server for `apps/web` on port 5173 |
| `npm run server` | FastAPI with reload on `127.0.0.1:8000` |
| `npm run build` | Typecheck + production build of the React app |
| `npm run typecheck` | TypeScript project references for web + shared |
| `npm run check` | Typecheck, Ruff lint, backend tests and production build |
| `npm run dev:desktop` | Tauri dev window (builds/runs the Rust shell) |
| `npm run sidecar` | Freeze the FastAPI backend with PyInstaller |
| `npm run tauri:build` | MSI/NSIS installer in `apps/desktop/src-tauri/target/release/bundle` |

`npm run sidecar` writes `apps/desktop/src-tauri/binaries/voxlink-server-<target-triple>.exe`,
which the Tauri shell starts automatically and stops on exit. Model weights are never embedded;
point `VOXLINK_MODELS_DIR` at a folder next to the installed app. See
[docs/PACKAGING.md](docs/PACKAGING.md).

---

## 🎮 OpenVorld (Development Harness)

**OpenVorld** is a pixel-art visual harness used **strictly during development** to watch the AI
agent crew work. It renders our multi-agent workflow as a little office: who is active, what task
each agent is on, and which checkpoints have been cleared.

> [!WARNING]
> OpenVorld is a **development-only tool**. It is **never** included in the final production build
> (EXE), never imported by `apps/` or `packages/`, and lives under `tools/` which is **gitignored**.
> Shipping the app does not require it.

**What it shows**

- 👥 **Multi-agent workflows in real time** — the architect, frontend, backend, audio, QA and
  translation agents working in parallel.
- 📋 **Task assignments** — who owns which task and what is currently in progress.
- 🏁 **Checkpoints** — phase milestones and completed work, so drift is obvious at a glance.

### Installation & setup

```bash
# 1. Clone the harness next to the app (tools/ is gitignored)
git clone https://github.com/DigitalDreams-Lab/OpenVorld.git tools/OpenVorld
cd tools/OpenVorld
npm install

# 2. Launch the dashboard
npm run dev

# 3. Open the dashboard
#    → http://127.0.0.1:5185  (engine: 127.0.0.1:4329)
```

Or, from the repository root, use the helper script which installs dependencies on first run and
starts the same dev server:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/openvorld.ps1
```

### Let your AI assistant set it up

Paste this into your coding agent (OpenCode, or similar) in a new project:

> "Please clone `https://github.com/DigitalDreams-Lab/OpenVorld` into a `tools/OpenVorld`
> directory, add `tools/` to `.gitignore`, run `npm install`, and launch the development server in
> the background. Then, map our current AI agents to OpenVorld members so I can visualize their
> progress."

### Screenshots

![OpenVorld Dashboard](https://raw.githubusercontent.com/DigitalDreams-Lab/OpenVorld/main/docs/screenshot-dashboard.png)
![OpenVorld Agents](https://raw.githubusercontent.com/DigitalDreams-Lab/OpenVorld/main/docs/screenshot-agents.png)

---

## 🔌 API

The API is versioned under `/api/v1`, binds to `127.0.0.1` only and requires no authentication
(single-user desktop app). Interactive docs live at <http://127.0.0.1:8000/docs>.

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
| `GET` / `PUT` | `/api/v1/settings` | Effective runtime settings; live TTS hot-reload |
| `GET` / `POST` | `/api/v1/sessions` | List and create meeting sessions |
| `GET` | `/api/v1/sessions/{id}` | Session with bilingual pairs and report |
| `POST` | `/api/v1/sessions/{id}/end` | Close a recording session |
| `POST` | `/api/v1/sessions/{id}/segments` | Append a typed utterance |
| `GET` / `POST` | `/api/v1/sessions/{id}/report` | Read or generate the bilingual report |
| `GET` | `/api/v1/sessions/{id}/export` | Markdown export |
| `GET` / `PUT` | `/api/v1/progress` | Build phase, percentage and audit trail |
| `GET` | `/api/v1/progress/reports` | Recent progress reports, newest first |
| `POST` | `/api/v1/orchestrator/chat` | Local orchestrator chat (reads/writes progress) |
| `POST` | `/api/v1/presentations/parse` | Parse a PDF/DOCX/Markdown/TXT deck into timed sections |
| `GET` | `/api/v1/connections` | Cloud credential status per capability (never the secret) |
| `POST` | `/api/v1/connections/test` | Probe one cloud provider with a read-only request |
| `POST` | `/api/v1/connections/test-all` | Probe every configured provider |

Adapters register at startup. A missing engine, model weight or cloud credential marks that
adapter unavailable — it never prevents the API from serving.

---

## ⚡ Performance & CPU Budget

The target machine is an **iMac 2011 with no usable GPU** under Windows 10. Every design choice
follows from that:

- faster-whisper `tiny` / `small` / `medium` with `int8` — never `float16` assumptions.
- Short audio windows and partial hypotheses; first-audio latency matters more than throughput.
- 4 threads for STT and 1–2 for TTS by default, configurable through `VOXLINK_*` settings.
- Streaming chunks instead of large batch jobs; no always-on model loading without a flag.
- 16 kHz mono PCM16 capture in the pipeline; the 48 kHz requirement applies to Windows and
  VoiceMeeter, not to the model input.

See [docs/HARDWARE.md](docs/HARDWARE.md) for measured budgets.

---

## 🔧 Configuration

Runtime settings live in `apps/server/app/core/config.py` (`pydantic-settings`, `VOXLINK_`
prefix) and can be supplied through `apps/server/.env`. User preferences for TTS mode and voice
are stored in SQLite (`setting_overrides`) and hot-reloaded into the live adapter without a
restart — from the Settings pane or the orchestrator.

| Variable | Default | Purpose |
|---|---|---|
| `VOXLINK_WHISPER_MODEL` | `small` | faster-whisper model (`tiny` / `base` / `small` / `medium`) |
| `VOXLINK_WHISPER_CPU_THREADS` | `4` | STT thread budget |
| `VOXLINK_CPU_THREADS` | `4` | global CPU budget shared by adapters |
| `VOXLINK_TTS_MODE` | `local` | `local` (Piper) or `cloud-clone` |
| `VOXLINK_PIPER_VOICE` | `en_US-amy-low` | local voice id |
| `VOXLINK_AUDIO_INPUT_DEVICE` | — | microphone name for backend capture |
| `VOXLINK_AUDIO_LOOPBACK_DEVICE` | — | system-audio capture endpoint (e.g. `CABLE Output`) |
| `VOXLINK_PRELOAD_MODELS` | `false` | Load heavy models at startup |
| `VOXLINK_MODELS_DIR` | `apps/server/models` | Model weights root |
| `VOXLINK_DATABASE_URL` | `sqlite:///./voxlink.db` | SQLite location, resolved under `apps/server/data` |

Cloud credentials are read from the environment only, are never logged, and a missing credential
disables just that adapter.

---

## 📚 Documentation

| Document | Contents |
|---|---|
| [MANUAL-SETUP.md](docs/MANUAL-SETUP.md) | **Start here.** One-click run, VoiceMeeter/VB-Cable install, AirPods HFP fix, routing, verification |
| [audio-setup.md](docs/audio-setup.md) | 48 kHz locking, routing scenarios, feedback prevention, troubleshooting |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Signal flow, layers, API contracts, diagnostics, storage |
| [ADAPTERS.md](docs/ADAPTERS.md) | `STTAdapter` / `TranslationAdapter` / `TTSAdapter` / `AudioRouter` contracts |
| [HARDWARE.md](docs/HARDWARE.md) | CPU and memory budgets, model sizing |
| [PACKAGING.md](docs/PACKAGING.md) | Sidecar build and Tauri MSI/NSIS packaging |
| [ROADMAP.md](docs/ROADMAP.md) | Phase plan and deferred work |
| [DEVELOPMENT-TOOLS.md](docs/DEVELOPMENT-TOOLS.md) | Project skills, MCP servers, OpenVorld (dev-only) |

---

## 🤝 Contributing

This is a personal, single-user project, but the conventions are strict and the codebase is easy
to work in:

1. **Read [`AGENTS.md`](AGENTS.md)** — it defines the architecture rules, CPU budget and the
   non-negotiable adapter pattern.
2. **Keep the adapter boundary.** Routes, services and UI depend only on the abstract interfaces
   in `apps/server/app/adapters/`; concrete engines are registered in `AdapterRegistry` during the
   FastAPI lifespan.
3. **Run the gate before opening a pull request:**

   ```powershell
   npm run check
   ```

   This runs TypeScript, Ruff, the backend test suite and a production build. Tests must pass
   offline — no model weights, no network, no real audio devices.
4. **Update the docs.** A change to architecture, a script, a port or a configuration key must be
   reflected in `README.md` and the relevant `docs/` file.
5. **Keep it local-first.** No telemetry, analytics or crash reporting; no new cloud egress
   without an explicit, documented opt-in.

Bug reports are welcome. Include the `VoxLink API` window output and the result of
`GET /api/v1/health`.

---

## 📄 License

VoxLink is a **personal-use project**, not published for redistribution. No open-source license
is declared yet, so all rights are reserved by the author. If you intend to redistribute or accept
external contributions, add a `LICENSE` file (for example MIT or Apache-2.0) before publishing.

---

<p align="center">
  <sub>Built with ❤️ by <b>EBIRANCO</b> — local-first, CPU-only, and yours.</sub>
</p>
