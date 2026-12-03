# VoxLink manual setup (Windows 10)

This is the complete, human-only setup. VoxLink itself starts with one command, but the audio
drivers and Bluetooth profile changes below need Administrator rights and GUI installers, so no
script can perform them.

Follow the sections in order. Total time: about 20–30 minutes, including one reboot.

- [0. What you need](#0-what-you-need)
- [1. Start VoxLink (one command)](#1-start-voxlink-one-command)
- [2. Install VoiceMeeter Banana and VB-Audio Cable](#2-install-voicemeeter-banana-and-vb-audio-cable)
- [3. Keep AirPods on high-quality audio](#3-keep-airpods-on-high-quality-audio)
- [4. Route audio in VoiceMeeter](#4-route-audio-in-voicemeeter)
- [5. Select devices in VoxLink](#5-select-devices-in-voxlink)
- [6. Verify everything](#6-verify-everything)
- [7. Troubleshooting](#7-troubleshooting)

---

## 0. What you need

| Requirement | Notes |
|---|---|
| Windows 10 (21H2 or newer) | 64-bit |
| **Python 3.11+** | <https://www.python.org/downloads/windows/> — tick *Add python.exe to PATH* |
| **Node.js 20.19+** | <https://nodejs.org/en/download> |
| VoiceMeeter Banana | Free; <https://vb-audio.com/Voicemeeter/banana.htm> |
| VB-Audio Virtual Cable | Free; <https://vb-audio.com/Cable/> |
| A microphone | USB or analog. A Bluetooth headset mic is **not** recommended. |
| AirPods (optional) | Only for listening; see section 3 first. |

> Standard VoiceMeeter (the non-Banana version) does not have enough virtual inputs for this
> routing plan. Use **Banana** (or Potato).

---

## 1. Start VoxLink (one command)

Open **PowerShell** in the repository folder and run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/run-app.ps1
```

Or, if you prefer npm:

```powershell
npm start
```

The script will:

1. Verify Python and Node.js are installed and print download links if they are not.
2. Create `.venv` and install the backend requirements the first time.
3. Run `npm install` the first time.
4. Open two windows — `VoxLink API (uvicorn)` and `VoxLink UI (Vite)`.
5. Open <http://127.0.0.1:5173> in your browser after 5 seconds.

Useful flags:

| Flag | Effect |
|---|---|
| `-NoBrowser` | Start the services without opening a browser |
| `-SkipInstall` | Start only; never create the venv or run `npm install` |

**To stop VoxLink:** close both PowerShell windows. Closing only the browser tab leaves the
servers running.

First transcription downloads the Whisper model (hundreds of MB) and can take a few minutes.
Later starts are fast.

> If Windows shows *"running scripts is disabled on this system"*, you skipped
> `-ExecutionPolicy Bypass`. Use the full command above.

---

## 2. Install VoiceMeeter Banana and VB-Audio Cable

Both are made by VB-Audio. Install **as Administrator**, in this order.

### 2.1 VoiceMeeter Banana

1. Download the installer from <https://vb-audio.com/Voicemeeter/banana.htm>
   (the `VBCABLE_Setup_x64.exe`-style ZIP contains `VoiceMeeter_Banana_Setup.exe`).
2. Right-click the installer → **Run as administrator**.
3. Accept the license, click **Install**, wait for the driver prompt, then **Finish**.
4. **Reboot.** Windows only registers the virtual audio endpoints after a restart.
5. After the reboot, open **VoiceMeeter Banana** from the Start menu and leave it running during
   calls. It must be open for the virtual devices to pass audio.

### 2.2 VB-Audio Virtual Cable

1. Download the ZIP from <https://vb-audio.com/Cable/>.
2. Extract it, right-click **`VBCABLE_Setup_x64.exe`** → **Run as administrator**.
3. Click **Install Driver** and accept the driver signature prompt.
4. **Reboot** again (or at minimum sign out and back in).

### 2.3 Confirm the devices exist

Open **Control Panel → Sound**:

| Tab | You should see |
|---|---|
| Playback | `VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)`, `VoiceMeeter Aux Input`, `CABLE Input (VB-Audio Virtual Cable)` |
| Recording | `VoiceMeeter Output (VB-Audio VoiceMeeter VAIO)`, `VoiceMeeter Aux Output`, `CABLE Output (VB-Audio Virtual Cable)` |

> **Naming trap:** applications *send* audio into `CABLE Input`; other applications *record* from
> `CABLE Output`. It feels backwards, but that is how the driver is named.

---

## 3. Keep AirPods on high-quality audio

AirPods expose two Bluetooth profiles. If Windows picks the **Hands-Free (HFP)** profile, audio
drops to telephone quality and all of VoxLink's synthesized speech sounds narrowband.

| Profile | Endpoint name | Quality |
|---|---|---|
| A2DP (Stereo) | `Headphones (AirPods Stereo)` | 44.1 / 48 kHz stereo |
| HFP (Hands-Free) | `Headset (AirPods Hands-Free AG Audio)` | 8 / 16 kHz mono |

### 3.1 Disable Handsfree Telephony

1. Connect the AirPods and let Windows finish installing both endpoints.
2. Open **Control Panel → Hardware and Sound → Devices and Printers**.
3. Right-click the AirPods entry → **Properties**.
4. Open the **Services** tab.
5. **Uncheck** `Handsfree Telephony`.
6. Click **OK**.
7. Disconnect and reconnect the AirPods.

### 3.2 Disable the HFP endpoint in Device Manager (if it is still listed)

1. Right-click **Start** → **Device Manager**.
2. Expand **Sound, video and game controllers**.
3. Right-click `AirPods Hands-Free AG Audio` → **Disable device**.
4. Also expand **Bluetooth**, find the same entry, and disable it there if it appears again.

### 3.3 Make the stereo endpoint the default

1. **Settings → System → Sound → Output** → choose `Headphones (AirPods Stereo)`.
2. Under **Input**, do **not** choose the AirPods headset microphone — selecting it re-enables HFP
   and drops the link back to telephone quality.
3. Use a USB or analog microphone instead. This is the recommended setup for meetings.

> VoxLink's **Diagnostics → Check VoiceMeeter status** panel lists any active Hands-Free
> endpoint, so you can confirm the profile stayed off.

---

## 4. Route audio in VoiceMeeter

Open **VoiceMeeter Banana** and use its **Menu → System Settings / Options** first.

### 4.1 Engine settings

- **Preferred Main SampleRate:** `48000`.
- **Buffering (WDM):** `512` (raise to `1024` if audio crackles).
- Click **Menu → Restart Audio Engine** after any change.

### 4.2 Hardware output (A1)

- Set **A1** to a **WDM** device: click the `A1` button at the top right and choose
  `WDM: Headphones (AirPods Stereo)` — or your wired headphones / speakers.
- A1 is what *you* hear. It must be a real playback device, not a virtual cable.
- Then set each strip's **A1** button (left of the fader) to on for anything you want to hear:
  usually the microphone strip (for monitoring) and the virtual input carrying the meeting.
- Leave **A2 / A3** empty unless you intentionally route to a second device.

### 4.3 Hardware input

- **Hardware Input 1:** select your physical microphone
  (`WDM: Microphone (…)`).
- Turn its **A1** off if you hear yourself; VoxLink reads the microphone directly, so monitoring
  is optional.
- Name the strip: right-click the strip label → rename to `Microphone`.

### 4.4 Virtual inputs

- **Strip 4 (VoiceMeeter VAIO)** — the *meeting / system audio* path.
  - Windows default playback can be `VoiceMeeter Input`, so Teams/Zoom/browser audio lands here.
  - Enable **A1** so you still hear the meeting.
  - This is also the endpoint VoxLink uses for its own output when you want translated speech
    mixed into the same bus.
- **Strip 5 (VoiceMeeter AUX)** — the *VoxLink translated voice* path, if you want it separate.
  - Enable **A1** (you hear the translation) and **B1** (the meeting app can receive it).
- **B1 / B2 outputs:** `VoiceMeeter Out B1` is what a meeting app can select as its microphone.
- Rename every strip you use (right-click the label) so the layout survives a reboot.
- Click **Menu → Save Settings** when the routing looks right.

### 4.5 What goes where (summary)

| Signal | Source | Destination |
|---|---|---|
| Meeting audio | Teams/Zoom → `VoiceMeeter Input` (strip 4) | A1 → AirPods |
| Your voice | Physical microphone → strip 1 | VoxLink STT (and A1 only if you want monitoring) |
| Translated voice | VoxLink → `VoiceMeeter Input` or AUX (strip 4/5) | A1 → AirPods, B1 → meeting mic |

---

## 5. Select devices in VoxLink

Start VoxLink (section 1), open **Settings → Devices**, and grant microphone access when the
browser asks. Without permission Windows shows labels like *"Microphone 1"* instead of real names.

Select these three roles:

| Role | Where | Choose |
|---|---|---|
| **Input** | Settings → Devices → *Input device (microphone)* | Your physical microphone, e.g. `Microphone (Generic USB Audio)` |
| **Output** | Settings → Devices → *Output device (headphones / AirPods)* | `VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)` |
| **Loopback** | `apps/server/.env` → `VOXLINK_AUDIO_LOOPBACK_DEVICE` | `CABLE Output (VB-Audio Virtual Cable)` |

Why these:

- **Input** is what the browser records from — the live transcript comes from here.
- **Output** is where synthesized translation is played. Sending it to `VoiceMeeter Input` lets
  VoiceMeeter mix it with the meeting and send it to A1 (your ears) and/or B1 (the meeting app).
  If you only want to listen privately, select `Headphones (AirPods Stereo)` instead.
- **Loopback** is the system-audio capture used by the backend `AudioRouter`. It is configured in
  `apps/server/.env` because Windows loopback endpoints are server-side WASAPI devices, not
  browser inputs.

Edit `apps/server/.env` (created automatically on first run):

```dotenv
# Your physical microphone (names are matched case-insensitively)
VOXLINK_AUDIO_INPUT_DEVICE=Microphone (Generic USB Audio)

# Where VoxLink plays translated speech (used by WASAPI routes)
VOXLINK_AUDIO_OUTPUT_DEVICE=VoiceMeeter Input (VB-Audio VoiceMeeter VAIO)

# System audio capture
VOXLINK_AUDIO_LOOPBACK_DEVICE=CABLE Output (VB-Audio Virtual Cable)
```

Restart the `VoxLink API` window after editing `.env`.

> If `CABLE Output` does not appear in the recording list, VB-Audio Cable is not installed —
> repeat section 2.2 and reboot.
>
> **Feedback warning:** never set the output and the loopback to the same physical endpoint. If
> VoxLink's output plays into the device it records from, you get a howling loop. The adapter
> rejects that combination; keep translated speech on the virtual cable.

Device IDs are stored per browser, so if you re-pair the AirPods or rename a device in Windows,
reselect it in Settings → Devices.

---

## 6. Verify everything

1. **Settings → Devices → Test audio** — you should hear a two-note chime in your headphones.
2. **Settings → Devices → Check VoiceMeeter status**:
   - Browser: virtual endpoint labels found.
   - WASAPI: `Voicemeeter Banana · N endpoint(s)`.
   - 48 kHz lock: green.
3. **Diagnostics → Microphone test** — record 3 seconds, hear it played back.
4. **Diagnostics → STT test** — speak a sentence, see the recognized text.
5. **Diagnostics → TTS test** — type a sentence, hear the synthesized voice.
6. Open **Live**, press start, and speak. Transcript and translation should appear line by line.

If a step fails, use the table below before assuming the app is broken.

---

## 7. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `scripts/run-app.ps1 cannot be loaded` | Execution policy | Use `powershell -ExecutionPolicy Bypass -File scripts/run-app.ps1` |
| "Python was not found" | Python not on PATH | Reinstall Python and tick *Add python.exe to PATH* |
| `.venv` creation fails | Python is Microsoft Store stub | Install python.org build, then delete `.venv` and rerun |
| `npm install` fails | Node too old / proxy | Install Node 20.19+, check `npm config get proxy` |
| UI loads but nothing transcribes | Whisper model still downloading | Watch the `VoxLink API` window; first run is slow |
| AirPods sound like a phone call | HFP profile active | Repeat section 3, then reconnect |
| AirPods vanish when the mic is used | Headset mic selected | Use a USB mic; do not select the AirPods mic |
| VoiceMeeter shows a red A1 | Exclusive-mode lock or rate mismatch | Uncheck exclusive mode; set 48 kHz; restart audio engine |
| Crackling or dropouts | 44.1 kHz endpoint, small buffer | Set all endpoints to 48 kHz; WDM buffer 1024 |
| No output devices in Settings | Microphone permission denied | Click *Enable microphone access & labels* |
| Output selection ignored | Browser/WebView has no `setSinkId` | Update WebView2/Chrome; VoxLink falls back with a warning |
| `CABLE Output` is silent | Nothing is playing into `CABLE Input` | Confirm the meeting app and VoxLink output target `CABLE Input` |
| Howling / echo | TTS routed into the microphone or its own loopback | Send TTS to VoiceMeeter/AirPods, never to the captured endpoint |
| `CABLE Output` missing entirely | VB-Audio Cable not installed | Section 2.2, reboot |

Still stuck? Check the `VoxLink API` window for the traceback, and
`GET http://127.0.0.1:8000/api/v1/health` for adapter status.

---

## Related documents

- [audio-setup.md](audio-setup.md) — deeper detail on 48 kHz locking, routing scenarios and the
  three VoiceMeeter plans.
- [ARCHITECTURE.md](ARCHITECTURE.md) — signal flow, API contracts, diagnostics endpoints.
- [HARDWARE.md](HARDWARE.md) — CPU and memory budget for Whisper and Piper.
