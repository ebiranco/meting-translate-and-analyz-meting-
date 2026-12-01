/**
 * Adapter contracts shared with the Python backend.
 *
 * The backend defines the authoritative abstract classes in
 * apps/server/app/adapters/base.py. These interfaces document the same
 * capability surface for anything that talks to the API from TypeScript.
 */

import type { LanguageTag, ProviderLocation } from "./types";

export interface AdapterDescriptor {
  /** Stable id used by config and the adapter registry, e.g. "faster-whisper". */
  id: string;
  name: string;
  version: string;
  location: ProviderLocation;
  languages: LanguageTag[];
  /** True when the adapter can run on CPU within the local model budget. */
  cpuCapable: boolean;
}

export interface AudioFrame {
  /** Raw PCM16 little-endian samples. */
  data: ArrayBuffer;
  sampleRate: number;
  channels: number;
  timestampMs: number;
}

export interface TranscriptionRequest {
  frames: AudioFrame[];
  language?: LanguageTag;
  /** Ask for partial hypotheses while the utterance is still streaming. */
  partial: boolean;
}

export interface TranscriptChunk {
  text: string;
  language: LanguageTag;
  confidence: number | null;
  isFinal: boolean;
  startMs: number;
  endMs: number;
}

export interface STTAdapter extends AdapterDescriptor {
  readonly kind: "stt";
  load(): Promise<void>;
  transcribe(request: TranscriptionRequest): Promise<TranscriptChunk[]>;
  unload(): Promise<void>;
}

export interface TranslationRequest {
  text: string;
  sourceLanguage: LanguageTag | "auto";
  targetLanguage: LanguageTag;
  context?: string[];
}

export interface TranslationChunk {
  text: string;
  sourceLanguage: LanguageTag;
  targetLanguage: LanguageTag;
  engine: string;
}

export interface TranslationAdapter extends AdapterDescriptor {
  readonly kind: "translation";
  load(): Promise<void>;
  translate(request: TranslationRequest): Promise<TranslationChunk>;
  unload(): Promise<void>;
}

export interface SpeechRequest {
  text: string;
  language: LanguageTag;
  /** "local" keeps everything on-device; "cloud-clone" uses the cloning API. */
  mode: "local" | "cloud-clone";
  voiceId?: string;
}

export interface TTSAdapter extends AdapterDescriptor {
  readonly kind: "tts";
  load(): Promise<void>;
  /** Streams PCM16 audio so playback can start before synthesis finishes. */
  synthesize(request: SpeechRequest): AsyncIterable<ArrayBuffer>;
  unload(): Promise<void>;
}

export type AudioSource = "microphone" | "system" | "file";
export type AudioSink = "speaker" | "virtual-cable" | "buffer";

export interface AudioRoute {
  id: string;
  source: AudioSource;
  sink: AudioSink;
  sampleRate: number;
  enabled: boolean;
}

export interface AudioRouter extends AdapterDescriptor {
  readonly kind: "audio-router";
  listInputs(): Promise<string[]>;
  listOutputs(): Promise<string[]>;
  start(route: AudioRoute): Promise<void>;
  stop(routeId: string): Promise<void>;
}
