# Audio setup — AirPods, Bluetooth headsets and VoiceMeeter Banana

> New to the project? Start with [MANUAL-SETUP.md](MANUAL-SETUP.md) — it walks through the
> one-command launcher, the VoiceMeeter/VB-Cable installers and the AirPods profile fix in order.
> This document goes deeper on sample rates and routing scenarios.

This guide configures Windows 10 + VoxLink for a Bluetooth headset (AirPods or similar) with
VoiceMeeter Banana. It covers the two failure modes that dominate real calls:

1. Windows falls back to the **Hands-Free (HFP)** profile, which drops the headset to narrowband
   and makes translated speech sound like a phone call.
2. VoiceMeeter, Windows and VoxLink disagree about the **sample rate**, which causes crackling,
   pitch shifts or a silent virtual cable.

VoxLink itself always captures at **PCM16, 16 kHz, mono** and resamples once at the edge. The
48 kHz requirement below belongs to Windows, VoiceMeeter and the Bluetooth output — it keeps the
shared-mode mix format stable so the resampler never sees a moving target.

---

## 1. Prerequisites

| Component | Version / notes |
|---|---|
| Windows | 10 21H2 or newer (WebView2 / Chromium audio APIs) |
| VoiceMeeter | Banana (recommended) or Potato; standard VoiceMeeter lacks enough strips |
| VB-Audio Cable | Installed by the VoiceMeeter installer; gives `CABLE Input` / `CABLE Output` |
| Browser | Chrome/Edge or the packaged Tauri WebView2 shell |
| VoxLink | `npm run server` + `npm run dev`, or the packaged desktop app |

Install VoiceMeeter Banana **as administrator**, then reboot. The virtual endpoints appear as:

- Playback: `VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)`, `VoiceMeeter Aux Input`,
  `VoiceMeeter VAIO3 Input`, `CABLE Input (VB-Audio Virtual Cable)`
- Recording: `VoiceMeeter Output (VB-Audio VoiceMeeter VAIO)`, `VoiceMeeter Aux Output`,
  `VoiceMeeter VAIO3 Output`, `CABLE Output (VB-Audio Virtual Cable)`

> `CABLE Input` is where applications **send** audio; `CABLE Output` is what other applications
> **record** from. The naming is inverted relative to how most people read it.

---

## 2. Keep AirPods on A2DP (disable Hands-Free Telephony)

AirPods expose two Bluetooth profiles:

| Profile | Windows endpoint | Quality | When it activates |
|---|---|---|---|
| A2DP (Stereo) | `Headphones (AirPods Stereo)` | 44.1/48 kHz stereo | Playback only |
| HFP (Hands-Free) | `Headset (AirPods Hands-Free AG Audio)` + `Headset Microphone (...)` | 8/16 kHz mono | Whenever the headset microphone is used |

If Windows routes playback to the `Hands-Free` endpoint, VoxLink's output is narrowband even
though Piper synthesized 22.05 kHz audio.

### Disable HFP on Windows 10

1. Connect the AirPods and wait for Windows to install both endpoints.
2. Open **Control Panel → Hardware and Sound → Devices and Printers**.
3. Right-click the AirPods device → **Properties** → **Services** tab.
4. Uncheck **Handsfree Telephony** → **OK**.
5. If the endpoint still exists: **Device Manager** → **Sound, video and game controllers** (and
   **Bluetooth**) → right-click `AirPods Hands-Free AG Audio` → **Disable device**.
6. In **Settings → System → Sound → Output**, select `Headphones (AirPods Stereo)` and confirm
   the HFP endpoint is absent or disabled.
7. In **Sound → Recording**, do **not** select the AirPods headset microphone. Use a USB/analog
   microphone or the laptop microphone instead; selecting the AirPods mic re-enables HFP.

> Disabling HFP removes the AirPods microphone. This is intentional: VoxLink needs a stable
> 48 kHz output more than it needs a Bluetooth microphone, and an HFP mic forces the whole link
> into narrowband. A separate USB microphone is the recommended configuration for meetings.

After changing Bluetooth services, disconnect and reconnect the AirPods.

---

## 3. Lock the 48 kHz sample rate

VoiceMeeter Banana runs its engine at one main sample rate. If any endpoint is 44.1 kHz the
engine resamples, latency grows and some WDM drivers refuse to open.

### 3.1 Windows playback endpoints

For **each** of these:

- `Headphones (AirPods Stereo)`
- `VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)`
- `VoiceMeeter Aux Input`
- `CABLE Input (VB-Audio Virtual Cable)`

do the following:

1. **Control Panel → Sound → Playback** → select the endpoint → **Properties**.
2. **Advanced** tab → **Default Format** → `16 bit, 48000 Hz (DVD Quality)`.
3. Uncheck **Allow applications to take exclusive control of this device** (shared mode keeps
   Teams/Zoom/VoxLink from fighting over the endpoint).
4. **Apply** → **OK**.

### 3.2 Windows recording endpoints

Repeat for `VoiceMeeter Output`, `VoiceMeeter Aux Output`, `CABLE Output`, and the physical
microphone:

1. **Sound → Recording** → **Properties → Advanced** → `2 channel, 16 bit, 48000 Hz` (mono
   microphones: `1 channel, 16 bit, 48000 Hz`).
2. Uncheck exclusive-mode control.

### 3.3 VoiceMeeter Banana engine

1. Open **VoiceMeeter Banana → Menu → System Settings / Options**.
2. Set **Preferred Main SampleRate** to `48000`.
3. Set **Buffering (WDM)** to `512` samples (≈ 10.7 ms). Raise to `1024` if audio crackles on
   the iMac-class CPU.
4. Set **MME Buffering** only if you must use MME; prefer WDM everywhere.
5. In the main VoiceMeeter window:
   - **Hardware Out → A1** = `WDM: Headphones (AirPods Stereo)`.
   - **A2/A3** = leave empty unless you route to a second device.
   - **Hardware Input 1** = your physical microphone.
   - **Virtual Inputs**: `VoiceMeeter VAIO` (strip 4) for meeting/system audio, `VoiceMeeter AUX`
     (strip 5) for VoxLink translated speech if you feed a meeting app.
6. Click **Menu → Restart Audio Engine** after every sample-rate change.
7. Verify the VoiceMeeter title bar or System Settings reports `48000` and no red `x` on A1.

### 3.4 Verify from VoxLink

1. Open **VoxLink → Settings → Devices** and click **Check VoiceMeeter status**.
2. Expected result:
   - Browser: virtual endpoint labels found.
   - WASAPI: `Voicemeeter Banana · N endpoint(s)`.
   - 48 kHz lock: green, all endpoints report 48 kHz.
3. If the lock is amber, one endpoint is still 44.1 kHz. Recheck sections 3.1–3.3, then restart
   the Windows Audio service (`services.msc → Windows Audio`) and the VoiceMeeter engine.

VoxLink reports the endpoint's *default* format, so a lock is only trustworthy after every
application that owns the device has been closed and reopened.

---

## 4. Route plan for VoxLink

Choose the scenario that matches your call. Select devices in **Settings → Devices**; the
browser picker is what `getUserMedia` and `setSinkId` actually use.

### A. Listen to a meeting and hear translations in AirPods

| Signal | Source | Destination |
|---|---|---|
| Meeting audio | Teams/Zoom → `VoiceMeeter Input` (strip 4) | VoiceMeeter A1 → AirPods |
| VoxLink capture (system) | `VoiceMeeter Output` / `CABLE Output` | VoxLink STT |
| VoxLink translation TTS | AirPods (browser output) | Your ears only |

- In VoiceMeeter, enable **A1** on the VAIO strip so you still hear the meeting.
- Do **not** send the translated TTS back to `VoiceMeeter Input`, or it becomes meeting audio and
  everyone hears the translation.
- VoxLink system capture uses the WASAPI loopback endpoint; the browser microphone is not needed
  in this scenario.

### B. Speak translated audio into a meeting

| Signal | Source | Destination |
|---|---|---|
| Your voice | Physical microphone | VoxLink STT + VoiceMeeter strip 1 (optional monitoring) |
| VoxLink translated TTS | Browser output → `CABLE Input` | `CABLE Output` becomes the meeting microphone |
| Meeting monitor | Meeting audio | AirPods via A1 |

- Set the meeting app's microphone to `CABLE Output (VB-Audio Virtual Cable)`.
- Keep your own monitoring on AirPods through A1; mute your mic strip to A1 to avoid hearing
  yourself.
- VoxLink's feedback guard rejects `source=system, sink=speaker` when the output and loopback
  endpoints are the same physical device. Route translated speech to the virtual cable instead.

### C. Conversation mode (both directions)

Use VoiceMeeter strips deliberately:

- Strip 1: physical microphone (VoxLink STT).
- Strip 2: system/meeting audio (VoxLink loopback STT).
- Strip 5 (AUX): VoxLink translated speech, routed to A1 and B1.
- A1 → AirPods; B1 → `VoiceMeeter Out B1` for the meeting app.

Label every strip in VoiceMeeter (right-click the strip label → rename) so the mapping survives
a reboot.

---

## 5. Pre-flight checklist

Run these before every important call:

- [ ] AirPods show as `Headphones (AirPods Stereo)`, not `Hands-Free`.
- [ ] Windows playback and recording default formats are 48 kHz.
- [ ] VoiceMeeter System Settings shows 48 kHz and A1 is green.
- [ ] VoxLink **Settings → Devices** lists the expected input and output; labels are visible.
- [ ] **Diagnostics → Microphone test** records and plays back through AirPods.
- [ ] **Diagnostics → STT test** returns the phrase you spoke.
- [ ] **Diagnostics → TTS test** speaks through AirPods.
- [ ] **Check VoiceMeeter status** is green for browser, WASAPI and 48 kHz.

The diagnostics tests run without creating a meeting session, so they are safe to use while the
meeting app is already open.

---

## 6. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| AirPods disappear when the mic is used | HFP re-enabled by selecting the headset mic | Disable Handsfree Telephony; use another mic |
| Translated voice sounds like a phone call | Playback on `Hands-Free AG Audio` | Disable HFP; select `AirPods Stereo` |
| Crackling / dropouts | 44.1 kHz endpoint or WDM buffer too small | Lock 48 kHz; set WDM buffering to 1024 |
| VoiceMeeter shows a red A1 | A1 device held in exclusive mode or rate mismatch | Uncheck exclusive mode; restart audio engine |
| VoxLink shows "No output devices" | Browser permission not granted | Settings → Devices → **Enable microphone access & labels** |
| Output selection ignored | Browser/WebView lacks sink selection | VoxLink warns; update WebView2/Chrome |
| `CABLE Output` is silent | Nothing is playing into `CABLE Input` | Confirm VoxLink TTS or meeting output targets `CABLE Input` |
| Howling / echo | TTS routed into the microphone or the same loopback endpoint | Route TTS to AirPods or a different virtual cable |
| STT test returns nothing | Wrong input device or muted mic | Re-run the mic test; check Windows input level |
| High latency | Whisper and VoiceMeeter competing for CPU | Lower the STT profile to `low`; keep WDM buffer 512–1024 |

If a device was renamed by Windows, delete `voxlink.audio.inputDeviceId` and
`voxlink.audio.outputDeviceId` from the browser's localStorage and reselect it. VoxLink persists
device IDs, but Windows can invalidate them after a Bluetooth re-pair.

---

## 7. Related documents

- `docs/ARCHITECTURE.md` — signal flow and API contracts.
- `docs/HARDWARE.md` — CPU and memory budget for Whisper/Piper.
- `.opencode/skills/audio-routing` — implementation rules for the `AudioRouter` adapter.
