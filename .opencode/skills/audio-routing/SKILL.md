---
name: Audio Routing (VoiceMeeter / VB-Cable)
description: Windows audio capture and routing for VoxLink using WASAPI, VoiceMeeter, and VB-Audio Virtual Cable. Use when implementing AudioRouter, debugging device selection, loopback capture, feedback, sample-rate or channel problems, or latency/ducking issues.
---

# Audio routing on Windows (VoiceMeeter + VB-Cable)

VoxLink captures two sources at once and plays translated speech without creating a feedback
loop. This skill covers the Windows-specific reality behind the `AudioRouter` adapter.

## Signal model

```
Microphone ──────────────┐
                         ├──► VoxLink AudioRouter ──► ring buffer ──► VAD/STT
System output (loopback) ┘                              │
                                                        └──► level meters
Translated TTS ──► physical speakers  AND/OR  ──► virtual cable ──► meeting app
```

Two independent routes:

1. **Capture route** — microphone + system loopback → STT.
2. **Playback route** — TTS → a chosen sink (headphones, or a virtual cable the meeting app
   listens to as its microphone).

Never route TTS back into the same capture endpoint. That is the classic howling loop.

## Devices and naming

- WASAPI exposes friendly names that are **not stable identifiers**. Persist the endpoint ID
  (`IMMDevice::GetId`, e.g. `{0.0.0.00000000}.{guid}`) and keep the friendly name only for UI.
- VB-Audio Virtual Cable installs `CABLE Input` (playback endpoint) and `CABLE Output`
  (recording endpoint). "Input" is where you *send* audio; "Output" is what the other app
  *records*. This inversion confuses everyone — verify with a level meter before shipping.
- VoiceMeeter installs several endpoints (`VoiceMeeter Input`, `VoiceMeeter Aux Input`,
  `VoiceMeeter VAIO3 Input`, plus matching outputs). Treat each strip as a separate logical
  device; do not assume a single "VoiceMeeter" device exists.
- Enumerate with `pycaw`/`soundcard`/`sounddevice` and cache the list; re-enumerate on
  `IMMNotificationClient` device-change events rather than polling every frame.

## Capture rules

- Request **WASAPI shared mode** at the endpoint mix format, then convert. Exclusive mode will
  fail whenever another app (Teams, Zoom, browser) holds the device.
- Convert everything to the pipeline contract: **PCM16, 16 kHz, mono, 20 ms frames**
  (320 samples). Do the resample once, at the edge, with a stateful resampler — not per frame
  with a naive ratio.
- Loopback capture on Windows yields the *render* stream. It is silent when nothing is playing;
  that is normal, not a broken route.
- WASAPI loopback packets arrive in bursts tied to the render engine period (often 10 ms).
  Buffer 3–5 periods before running VAD so a missed callback does not clip word onsets.
- Clock drift: capture and playback devices have different crystals. Over a 30-minute meeting
  they diverge. Use a bounded ring buffer with drop-oldest/insert-silence policy and log
  overflow/underflow counts; never let latency grow without bound.

## Playback and echo

- Prefer **headphones** for translation playback. Speakers + open mic guarantees echo.
- If speakers are unavoidable, enable WASAPI loopback-based echo suppression or route TTS to a
  virtual cable that the meeting app consumes, not to the room.
- Duck the source playback by 6–12 dB while TTS is speaking (sidechain from the TTS stream),
  and restore over ~150 ms. Do not hard-mute; it sounds broken.
- TTS first chunk target is 200–500 ms (`docs/HARDWARE.md`). Start playback on the first chunk;
  never wait for the full utterance.

## Latency budget

| Stage | Target |
|---|---|
| Frame | 20 ms fixed |
| Capture buffer | 40–100 ms |
| VAD / endpoint | 150–300 ms |
| TTS first chunk | 200–500 ms |
| End-to-end | < 2.5 s |

If end-to-end slips, measure each stage with monotonic timestamps before changing models.

## VoiceMeeter / VB-Cable setup recipes

### A. Translate a meeting you are listening to (no mic)
1. Meeting app output → `VoiceMeeter Input` (or `CABLE Input`).
2. VoxLink captures `VoiceMeeter Output` / `CABLE Output` (loopback of that render endpoint).
3. VoxLink TTS → your headphones.

### B. Speak translated audio into a meeting
1. VoxLink mic capture → your physical microphone.
2. VoxLink TTS → `CABLE Input`.
3. Meeting app microphone → `CABLE Output`.
4. Keep your own monitoring on headphones via a second sink if you need to hear yourself.

### C. Both directions (conversation mode)
Use VoiceMeeter strips: hardware mic on strip 1, system on strip 2, TTS on strip 3 (virtual).
Route A1 to headphones and B1 to the virtual cable. Label every strip in VoiceMeeter so the
mapping survives a reboot.

## Implementation notes for `AudioRouter`

- `list_inputs()` / `list_outputs()` return **stable IDs**, with friendly names available for
  the UI.
- `start_route()` validates that capture and playback endpoints differ and that the requested
  format is supported; raise a typed error otherwise.
- `pump()` taps the stream without consuming it (STT + meters both need the frames).
- `stop_route()` must be idempotent and must not leave the device held. Release COM objects and
  close streams in `finally`.
- All device I/O is blocking: run it in a dedicated thread and bridge to async with a queue.
  Never call WASAPI from the event loop.
- Surface a non-fatal warning when a configured device is missing; fall back to the system
  default and tell the UI. Do not crash the session.

## Troubleshooting checklist

- [ ] Sample-rate mismatch (44.1 kHz device vs 16 kHz pipeline) → resample at the edge.
- [ ] Stereo captured as mono → downmix `(L+R)/2`, do not drop a channel.
- [ ] Silence from loopback → nothing is playing, or the wrong render endpoint was chosen.
- [ ] Howling → TTS routed into the captured mic/cable; break the loop.
- [ ] Growing delay → clock drift or unbounded buffer; cap it and log overruns.
- [ ] Device "not found" after reboot → friendly name changed; persist endpoint IDs.
- [ ] Crackling → buffer too small or thread starved by Whisper; keep audio thread at normal
      priority and never block it on model inference.
