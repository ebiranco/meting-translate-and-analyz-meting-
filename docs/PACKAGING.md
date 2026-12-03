# Packaging — desktop build with the Python sidecar

VoxLink ships as a Tauri 2 desktop app. The Rust shell is a thin wrapper: it loads the React
bundle and supervises a bundled FastAPI backend (`voxlink-server.exe`).

```
VoxLink.exe
├── WebView2  → apps/web/dist (React)
└── voxlink-server-<target-triple>.exe   (PyInstaller, FastAPI + adapters)
        ↕ 127.0.0.1:8000
```

## 1. Prerequisites

- Node.js 20.19+ and `npm install`
- Python 3.11/3.12 virtualenv at `.venv` (`scripts/setup.ps1`)
- Rust 1.77.2+ and the Tauri prerequisites (`cargo`, WebView2)
- PyInstaller (installed automatically by the build script)

## 2. Build the sidecar

```powershell
npm run sidecar
```

The script:

1. Detects the Rust host triple (`rustc -vV`), defaulting to `x86_64-pc-windows-msvc`.
2. Runs PyInstaller on `apps/server/voxlink_server.py` with the `app` and `uvicorn` submodules
   collected.
3. Writes `apps/desktop/src-tauri/binaries/voxlink-server-<triple>.exe`.

Tauri resolves `externalBin: ["binaries/voxlink-server"]` by appending the target triple, so the
suffix is mandatory.

## 3. Build the installer

```powershell
npm run tauri:build
```

Output: `apps/desktop/src-tauri/target/release/bundle/` (MSI and NSIS).

## 4. Development without packaging

`npm run tauri:dev` starts the shell but the sidecar is optional: if the binary is missing the
Rust code logs a message and continues. Run the backend separately:

```powershell
npm run server      # uvicorn on 127.0.0.1:8000
npm run tauri:dev   # or: npm run dev for a browser-only workflow
```

## 5. Models, data and secrets at runtime

Nothing heavy is embedded in the executable:

| Data | Default location | Override |
|---|---|---|
| Whisper / Piper weights | `apps/server/models` | `VOXLINK_MODELS_DIR` |
| SQLite database | `apps/server/data/voxlink.db` | `VOXLINK_DATABASE_URL` |
| Cloud credentials | `apps/server/.env` | environment variables |

In an installed build, point `VOXLINK_MODELS_DIR` at a folder beside the executable (or use an
absolute path) and download the weights once. Model weights and `.env` files are never committed
or bundled.

## 6. Lifecycle

- The shell spawns the sidecar in `setup()` and streams its stdout/stderr to the console.
- On `RunEvent::Exit` the child process is killed so no orphaned server keeps port 8000.
- If the sidecar exits early, the UI health probe reports `offline` and the app stays usable.

## 7. Troubleshooting

| Symptom | Fix |
|---|---|
| `sidecar not bundled` | Run `npm run sidecar` before `npm run tauri:build` |
| Port 8000 already in use | Stop the dev server or another VoxLink instance |
| `WebView2 not found` | Install the Evergreen WebView2 runtime |
| Sidecar exits immediately | Run the exe from a terminal to read the traceback |
| Models missing | Set `VOXLINK_MODELS_DIR` and download weights |
