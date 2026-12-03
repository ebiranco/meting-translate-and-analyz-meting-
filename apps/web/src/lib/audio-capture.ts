/**
 * Microphone capture -> 16 kHz mono PCM16.
 *
 * The backend's streaming endpoint expects raw PCM16 little-endian frames, so we
 * capture with WebAudio, downsample from the device rate, and hand Int16Array
 * chunks to the caller. No audio is ever written to disk in the browser.
 */

export interface PcmCapture {
  stop: () => void;
}

export interface PcmCaptureOptions {
  deviceId?: string | null;
  targetRate?: number;
  onChunk: (chunk: Int16Array) => void;
  onLevel?: (level: number, peak: number) => void;
}

export interface RecordedPcm {
  samples: Int16Array;
  sampleRate: number;
  durationMs: number;
}

export interface PcmRecording {
  /** Stop capture and resolve with every sample collected so far. */
  stop: () => Promise<RecordedPcm>;
  /** Stop capture and discard the recording (used on unmount). */
  cancel: () => void;
}

export interface PcmRecordingOptions {
  deviceId?: string | null;
  targetRate?: number;
  onLevel?: (level: number, peak: number) => void;
}

function concatChunks(chunks: Int16Array[]): Int16Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

/**
 * Collect microphone PCM16 until `stop()` is called. Diagnostics use this to
 * record a short phrase and then either play it back or send it to STT.
 */
export async function startPcmRecording(
  options: PcmRecordingOptions = {},
): Promise<PcmRecording> {
  const targetRate = options.targetRate ?? 16_000;
  const chunks: Int16Array[] = [];
  let stopped = false;
  let stopping: Promise<RecordedPcm> | null = null;

  const capture = await startPcmCapture({
    deviceId: options.deviceId,
    targetRate,
    onChunk: (chunk) => {
      if (!stopped) chunks.push(chunk);
    },
    onLevel: options.onLevel,
  });

  const finish = (): RecordedPcm => {
    const samples = concatChunks(chunks);
    chunks.length = 0;
    return {
      samples,
      sampleRate: targetRate,
      durationMs: Math.round((samples.length / targetRate) * 1000),
    };
  };

  return {
    stop() {
      if (stopping) return stopping;
      stopped = true;
      capture.stop();
      stopping = Promise.resolve(finish());
      return stopping;
    },
    cancel() {
      if (stopped) return;
      stopped = true;
      chunks.length = 0;
      capture.stop();
    },
  };
}

export function downsample(
  input: Float32Array,
  inputRate: number,
  targetRate: number,
): Float32Array {
  if (targetRate >= inputRate) return input;
  const ratio = inputRate / targetRate;
  const length = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(Math.floor((i + 1) * ratio), input.length);
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += input[j] ?? 0;
    output[i] = sum / Math.max(1, end - start);
  }
  return output;
}

export function floatToPcm16(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, input[i] ?? 0));
    output[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return output;
}

export async function startPcmCapture(options: PcmCaptureOptions): Promise<PcmCapture> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Microphone capture is not available in this environment.");
  }

  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    ...(options.deviceId ? { deviceId: { exact: options.deviceId } } : {}),
  };

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: audioConstraints,
    video: false,
  });

  const context = new AudioContext();
  await context.resume();

  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.65;
  source.connect(analyser);

  const processor = context.createScriptProcessor(2048, 1, 1);
  const targetRate = options.targetRate ?? 16_000;
  const levelBuffer = new Float32Array(analyser.fftSize);

  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    const input = event.inputBuffer.getChannelData(0);
    const downsampled = downsample(input, context.sampleRate, targetRate);
    options.onChunk(floatToPcm16(downsampled));

    analyser.getFloatTimeDomainData(levelBuffer);
    let peak = 0;
    let energy = 0;
    for (let i = 0; i < levelBuffer.length; i += 1) {
      const value = levelBuffer[i] ?? 0;
      const magnitude = Math.abs(value);
      if (magnitude > peak) peak = magnitude;
      energy += value * value;
    }
    const rms = Math.sqrt(energy / levelBuffer.length);
    options.onLevel?.(Math.min(1, rms * 4), Math.min(1, peak));
  };

  // A zero-gain sink keeps the processor alive without echoing the mic.
  const sink = context.createGain();
  sink.gain.value = 0;
  source.connect(processor);
  processor.connect(sink);
  sink.connect(context.destination);

  return {
    stop() {
      try {
        processor.disconnect();
        source.disconnect();
        sink.disconnect();
      } finally {
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
      }
    },
  };
}
