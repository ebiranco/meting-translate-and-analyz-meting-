/**
 * Browser audio device discovery.
 *
 * The backend's WASAPI list is authoritative for routing, but only the browser
 * can tell us which physical endpoint `getUserMedia` and `setSinkId` will use.
 * Device ids are origin-scoped and stable, so selections are persisted in
 * localStorage rather than in the database.
 */

export type BrowserAudioDeviceKind = "input" | "output";

export interface BrowserAudioDevice {
  id: string;
  label: string;
  kind: BrowserAudioDeviceKind;
  isDefault: boolean;
}

export interface BrowserAudioDevices {
  inputs: BrowserAudioDevice[];
  outputs: BrowserAudioDevice[];
}

export const VOICEMEETER_LABEL_MARKERS = [
  "voicemeeter",
  "vb-audio",
  "vb audio",
  "cable input",
  "cable output",
] as const;

export function isVoiceMeeterLabel(label: string): boolean {
  const lower = label.toLocaleLowerCase();
  return VOICEMEETER_LABEL_MARKERS.some((marker) => lower.includes(marker));
}

export function detectVoiceMeeterDevices(devices: BrowserAudioDevices): BrowserAudioDevice[] {
  return [...devices.inputs, ...devices.outputs].filter((device) =>
    isVoiceMeeterLabel(device.label),
  );
}

function toDevice(
  device: MediaDeviceInfo,
  kind: BrowserAudioDeviceKind,
  index: number,
): BrowserAudioDevice {
  const fallback = kind === "input" ? `Microphone ${index + 1}` : `Output ${index + 1}`;
  return {
    id: device.deviceId,
    label: device.label || fallback,
    kind,
    isDefault: device.deviceId === "default" || device.label.toLowerCase().includes("default"),
  };
}

export async function enumerateBrowserAudioDevices(): Promise<BrowserAudioDevices> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    throw new Error("This browser cannot enumerate audio devices.");
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs: BrowserAudioDevice[] = [];
  const outputs: BrowserAudioDevice[] = [];

  devices.forEach((device, index) => {
    if (!device.deviceId) return;
    if (device.kind === "audioinput") inputs.push(toDevice(device, "input", index));
    if (device.kind === "audiooutput") outputs.push(toDevice(device, "output", index));
  });

  return { inputs, outputs };
}

/**
 * Ask for microphone permission once, then release the track immediately.
 * Without permission most browsers hide device labels and output sinks.
 */
export async function requestMicrophonePermission(): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Microphone access is not available in this environment.");
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  stream.getTracks().forEach((track) => track.stop());
}

export const DEVICE_STORAGE_KEYS = {
  input: "voxlink.audio.inputDeviceId",
  output: "voxlink.audio.outputDeviceId",
} as const;

export function readStoredDeviceId(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storeDeviceId(key: string, value: string | null): void {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    /* private mode or storage disabled: selection lasts for this session only */
  }
}

/** Pick a valid id, preferring the saved value, then the OS default, then the first entry. */
export function reconcileDeviceId(
  current: string | null,
  stored: string | null,
  devices: BrowserAudioDevice[],
): string | null {
  const ids = new Set(devices.map((device) => device.id));
  if (current && ids.has(current)) return current;
  if (stored && ids.has(stored)) return stored;
  return devices.find((device) => device.isDefault)?.id ?? devices[0]?.id ?? null;
}
