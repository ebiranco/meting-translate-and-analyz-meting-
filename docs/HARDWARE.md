# Hardware budget — iMac 2011, Windows 10, CPU only

## Target machine (assumed)

| Component | Value |
|---|---|
| Chassis | iMac 2011 (21.5" or 27") |
| CPU | Intel Sandy Bridge, 4 cores / 4 threads (e.g. i5-2400S, i5-2500S) |
| GPU | AMD Radeon HD 6750M/6770M or similar — **not used for inference** |
| RAM | 8 GB minimum, 16 GB recommended |
| Storage | SATA SSD strongly recommended (HDD makes model load painful) |
| OS | Windows 10 x64 (Boot Camp) |
| Audio | Built-in mic/speakers; WASAPI shared mode |

No CUDA, no Vulkan compute, no AVX-512. Assume AVX2 only.

## Resource budget

| Component | RAM | Threads | Notes |
|---|---|---|---|
| Windows 10 idle | ~2.5–3.5 GB | — | baseline |
| FastAPI + Python | ~150–250 MB | 1 | |
| faster-whisper `tiny` int8 | ~0.8–1.2 GB | 2 | fastest, lower accuracy |
| faster-whisper `small` int8 | ~1.5–2.0 GB | 4 | recommended default |
| faster-whisper `medium` int8 | ~3.5–4.5 GB | 4 | only with 16 GB RAM |
| Piper voice (low/medium) | ~150–300 MB | 1–2 | ONNX runtime |
| Headroom | ≥2 GB | — | avoid swapping |

Never run whisper `medium` and a large translation model at the same time on an 8 GB machine.

## Latency targets

| Stage | Target | Acceptable |
|---|---|---|
| Audio frame | 20 ms | fixed |
| VAD / endpoint | 150–300 ms | 500 ms |
| Partial transcript | 300–700 ms | 1.2 s |
| Final transcript | 0.8–2.0 s | 3 s |
| Translation | 150–600 ms | 1.5 s |
| TTS first audio chunk | 200–500 ms | 1 s |
| End-to-end (speech → translated speech) | **< 2.5 s** | 4 s |

These numbers drive design decisions: streaming partials, short context windows, small models,
and no per-utterance model reloads.

## Recommended defaults

```ini
VOXLINK_WHISPER_MODEL=small
VOXLINK_WHISPER_COMPUTE_TYPE=int8
VOXLINK_WHISPER_CPU_THREADS=4
VOXLINK_CPU_THREADS=4
VOXLINK_PIPER_VOICE=en_US-amy-low
VOXLINK_TTS_MODE=local
```

Profiles exposed in the UI (`packages/shared/src/constants.ts`):

| Profile | Whisper | Threads | Use |
|---|---|---|---|
| Low | tiny | 2 | 8 GB RAM, simultaneous apps |
| Balanced | small | 4 | default |
| Quality | medium | 4 | 16 GB RAM, offline transcription |

## Python on this hardware

- Python 3.11 or 3.12 is the safest choice for `piper-tts` wheels on Windows.
- Python 3.13 works for FastAPI/Pydantic/SQLAlchemy; Piper may need a prebuilt wheel or a
  separate 3.12 environment for the voice runtime.
- Install CPU-only builds. Do not install `onnxruntime-gpu`, CUDA toolkits or `torch` with CUDA.
- Keep the virtualenv on the SSD, not a spinning disk.

## Measurement plan (Phase 4)

1. Instrument each pipeline stage with monotonic timestamps.
2. Log p50/p95 latency per stage to a local JSONL file (no telemetry).
3. Record CPU and RAM with Windows Performance Monitor during a 30-minute meeting.
4. Tune thread counts until STT and TTS stop contending.
5. Publish results in this document.

### Current budget check

The Phase 4 design keeps the live process inside the 3 GB target:

| State | Expected resident memory |
|---|---|
| API + SQLite + UI, no models loaded | ~200–300 MB |
| `small` int8 whisper loaded | +1.5–2.0 GB |
| Piper low/medium voice loaded | +150–300 MB |
| Peak (both loaded, one session) | **~2.2–2.6 GB** |

Models are lazy by default (`VOXLINK_PRELOAD_MODELS=false`), so an idle install stays small. Use
`tiny` on 8 GB machines if the browser and a call client are running at the same time.

## What will not work well

- Whisper `large` models: too slow and too much RAM.
- GPU-only translation stacks (e.g. large transformer inference on PyTorch CUDA).
- Running a browser with many tabs, Teams/Zoom and local inference simultaneously on 8 GB.
- Real-time speaker diarization plus translation plus TTS on 4 threads; diarization should be
  post-processing, not live.
