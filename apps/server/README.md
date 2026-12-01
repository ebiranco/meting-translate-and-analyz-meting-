# VoxLink backend

FastAPI service that owns audio routing, model inference and persistence.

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
├── adapters/      # abstract contracts + registry (no implementations yet)
├── api/routes/    # HTTP endpoints (health only in Phase 1)
├── core/          # pydantic-settings configuration
├── db/            # SQLAlchemy engine/session, empty Base
├── domain/        # Pydantic domain models
└── main.py        # app factory + lifespan wiring
tests/             # contract and health tests (no model weights required)
```

## Endpoints

| Path | Description |
|---|---|
| `GET /api/v1/health` | status, device, adapter inventory |
| `GET /health` | unversioned alias |
| `GET /docs` | Swagger UI |

## Notes

- Everything local must run on CPU with `int8` compute types.
- `faster-whisper` and `piper-tts` are listed in `requirements.txt` but are not imported until
  their adapters exist in Phase 2/3.
- Models and the SQLite database live under `models/` and `data/`, both gitignored.
