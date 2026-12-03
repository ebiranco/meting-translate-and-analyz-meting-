# VoxLink backend

FastAPI service that owns audio routing, model inference and persistence. It runs locally on
`127.0.0.1:8000` and is bundled as `voxlink-server.exe` for the desktop build.

## Run

```powershell
python -m venv ../../.venv
..\..\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
python -m uvicorn app.main:app --reload --port 8000
```

From the repo root: `npm run server`.

## Layout

```
app/
├── adapters/      # abstract contracts, registry, factory and concrete engines
│   ├── audio/     # WASAPI router + Silero/RMS VAD
│   ├── stt/       # faster-whisper (int8, CPU)
│   ├── translation/  # local phrase MT + optional cloud MT
│   └── tts/       # Piper, cloud clone and the hybrid service
├── api/routes/    # health, audio, stt (WS), translation, tts, settings, sessions, progress
├── core/          # pydantic-settings configuration
├── db/            # SQLAlchemy models, repository and session plumbing
├── domain/        # Pydantic domain models (mirror packages/shared)
├── services/      # live pipeline, orchestrator, runtime settings, summarizer
└── main.py        # app factory + lifespan wiring
tests/             # adapter, repository, API and report tests (no model weights)
```

## Endpoints

| Path | Description |
|---|---|
| `GET /api/v1/health` | status, device, adapter inventory |
| `GET /health` | unversioned alias |
| `GET /api/v1/audio/devices` | WASAPI input/output/loopback devices |
| `WS /api/v1/stt/stream` | PCM16 in, partial/final transcript events out |
| `POST /api/v1/translation` | translate one utterance |
| `GET /api/v1/tts/voices` | available voices |
| `POST /api/v1/tts/speak` | streaming PCM16 speech |
| `GET/PUT /api/v1/settings` | effective settings, live TTS hot-reload |
| `GET/POST /api/v1/sessions` | meeting history and creation |
| `POST /api/v1/sessions/{id}/report` | generate the bilingual report |
| `GET /docs` | Swagger UI |

## Notes

- Everything local runs on CPU with `int8` compute types. Never assume CUDA or `float16`.
- `faster-whisper`, `piper-tts` and `sounddevice` are optional at runtime: a missing engine
  degrades one capability and never stops the API from starting.
- Models and the SQLite database live under `models/` and `data/`, both gitignored.
- Tests inject fake models and devices; they pass offline and never download weights.
