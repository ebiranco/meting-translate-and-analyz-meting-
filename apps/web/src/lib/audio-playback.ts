/**
 * PCM16 playback with explicit output-device selection.
 *
 * Web Audio's `AudioContext.destination` always follows the OS default sink.
 * To honour the "Output device" picker we encode the samples as a WAV blob and
 * play it through an `<audio>` element, whose `setSinkId()` is supported by
 * Chromium/WebView2. When sink selection is unavailable we fall back to the
 * default device and report it so the UI can warn the user.
 */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}

/** Encode mono PCM16 as a RIFF/WAVE blob that `<audio>` can play. */
export function encodeWav(samples: Int16Array, sampleRate: number): Blob {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);

  const output = new Uint8Array(buffer, 44);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index] ?? 0;
    output[index * 2] = sample & 0xff;
    output[index * 2 + 1] = (sample >> 8) & 0xff;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

/** Per-frame RMS levels (0..1) used to animate a meter during playback. */
export function computeEnvelope(
  samples: Int16Array,
  sampleRate: number,
  frameMs = 50,
): number[] {
  const frameSize = Math.max(1, Math.floor((sampleRate * frameMs) / 1000));
  const frames: number[] = [];
  for (let start = 0; start < samples.length; start += frameSize) {
    const end = Math.min(start + frameSize, samples.length);
    let energy = 0;
    for (let index = start; index < end; index += 1) {
      const value = (samples[index] ?? 0) / 32768;
      energy += value * value;
    }
    const rms = Math.sqrt(energy / Math.max(1, end - start));
    frames.push(Math.min(1, rms * 4));
  }
  return frames;
}

function scalePcm16(samples: Int16Array, volume: number): Int16Array {
  const gain = clamp01(volume);
  if (gain >= 0.999) return samples;
  const output = new Int16Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const scaled = Math.round((samples[index] ?? 0) * gain);
    output[index] = Math.max(-32768, Math.min(32767, scaled));
  }
  return output;
}

type SinkCapableAudio = HTMLAudioElement & {
  setSinkId?: (deviceId: string) => Promise<void>;
};

export interface PlaybackOptions {
  deviceId?: string | null;
  volume?: number;
  onLevel?: (level: number) => void;
  onProgress?: (seconds: number) => void;
  onEnded?: () => void;
}

export interface PlaybackHandle {
  /** False when the requested sink could not be applied (default device used). */
  deviceApplied: boolean;
  durationMs: number;
  stop: () => void;
}

/**
 * Play one PCM16 buffer. Resolves once playback has actually started.
 */
export async function playPcm16(
  samples: Int16Array,
  sampleRate: number,
  options: PlaybackOptions = {},
): Promise<PlaybackHandle> {
  if (samples.length === 0) throw new Error("There is no audio to play.");

  const rendered = scalePcm16(samples, options.volume ?? 1);
  const blob = encodeWav(rendered, sampleRate);
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url) as SinkCapableAudio;
  audio.preload = "auto";

  let deviceApplied = true;
  if (options.deviceId) {
    if (typeof audio.setSinkId === "function") {
      try {
        await audio.setSinkId(options.deviceId);
      } catch {
        deviceApplied = false;
      }
    } else {
      deviceApplied = false;
    }
  }

  const envelope = computeEnvelope(rendered, sampleRate);
  const durationMs = Math.round((rendered.length / sampleRate) * 1000);
  let timer: number | null = null;
  let finished = false;

  const cleanup = () => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    audio.onended = null;
    audio.onerror = null;
    URL.revokeObjectURL(url);
  };

  const handleEnded = () => {
    if (finished) return;
    finished = true;
    cleanup();
    options.onLevel?.(0);
    options.onEnded?.();
  };

  audio.onended = handleEnded;
  audio.onerror = handleEnded;

  if (envelope.length > 0 && (options.onLevel || options.onProgress)) {
    timer = window.setInterval(() => {
      const seconds = audio.currentTime;
      options.onProgress?.(seconds);
      if (options.onLevel) {
        const index = Math.min(
          envelope.length - 1,
          Math.max(0, Math.floor((seconds * 1000) / 50)),
        );
        options.onLevel(envelope[index] ?? 0);
      }
    }, 50);
  }

  try {
    await audio.play();
  } catch (caught) {
    finished = true;
    cleanup();
    throw caught;
  }

  return {
    deviceApplied,
    durationMs,
    stop() {
      if (finished) return;
      finished = true;
      audio.pause();
      audio.currentTime = 0;
      cleanup();
      options.onLevel?.(0);
    },
  };
}

function addTone(
  buffer: Float32Array,
  sampleRate: number,
  frequency: number,
  startSeconds: number,
  durationSeconds: number,
  gain: number,
): void {
  const start = Math.floor(startSeconds * sampleRate);
  const count = Math.floor(durationSeconds * sampleRate);
  const fadeIn = Math.max(1, Math.floor(0.02 * sampleRate));
  const fadeOut = Math.max(1, Math.floor(0.05 * sampleRate));

  for (let index = 0; index < count; index += 1) {
    const position = start + index;
    if (position >= buffer.length) break;
    const envelope = Math.min(1, index / fadeIn, (count - index) / fadeOut);
    const value = Math.sin((2 * Math.PI * frequency * index) / sampleRate) * gain * envelope;
    buffer[position] = (buffer[position] ?? 0) + value;
  }
}

function toPcm16(buffer: Float32Array): Int16Array {
  const output = new Int16Array(buffer.length);
  for (let index = 0; index < buffer.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, buffer[index] ?? 0));
    output[index] = Math.round(sample < 0 ? sample * 0x8000 : sample * 0x7fff);
  }
  return output;
}

export const TEST_TONE_SAMPLE_RATE = 48_000;

/** A short two-note chime routed through the selected output device. */
export function buildTestTone(sampleRate = TEST_TONE_SAMPLE_RATE): Int16Array {
  const buffer = new Float32Array(Math.floor(sampleRate * 0.85));
  addTone(buffer, sampleRate, 880, 0.05, 0.22, 0.28);
  addTone(buffer, sampleRate, 1174.66, 0.32, 0.36, 0.26);
  return toPcm16(buffer);
}

export interface MixPreview {
  samples: Int16Array;
  sampleRate: number;
  durationMs: number;
}

/**
 * Two overlapping tones: the low "original" bed and the higher "translated"
 * foreground. Levels come from the persisted mix so the meter reflects the
 * slider positions without sending anything to the backend.
 */
export function buildMixPreview(
  originalVolume: number,
  translatedVolume: number,
  sampleRate = TEST_TONE_SAMPLE_RATE,
): MixPreview {
  const durationSeconds = 2.4;
  const buffer = new Float32Array(Math.floor(sampleRate * durationSeconds));
  addTone(buffer, sampleRate, 196, 0.04, 2.3, 0.3 * clamp01(originalVolume));
  addTone(buffer, sampleRate, 523.25, 0.55, 1.35, 0.36 * clamp01(translatedVolume));
  addTone(buffer, sampleRate, 659.25, 0.55, 1.35, 0.16 * clamp01(translatedVolume));
  return {
    samples: toPcm16(buffer),
    sampleRate,
    durationMs: Math.round(durationSeconds * 1000),
  };
}
