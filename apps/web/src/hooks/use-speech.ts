import { useCallback, useEffect, useRef, useState } from "react";

import { synthesizeSpeech } from "@/lib/api";

interface SpeechState {
  /** Synthesize and play one line. Safe to call again: the previous line stops. */
  speak: (text: string, language?: string) => Promise<void>;
  stop: () => void;
  speaking: boolean;
  error: string | null;
}

/**
 * Play streaming PCM16 from `/api/v1/tts/speak` through the Web Audio API.
 *
 * The backend streams raw little-endian 16-bit samples; the response headers
 * carry the sample rate. Synthesis happens before playback starts, so the UI
 * stays responsive and the adapter's own streaming still bounds memory.
 */
export function useSpeech(): SpeechState {
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);

  const stop = useCallback(() => {
    const source = sourceRef.current;
    sourceRef.current = null;
    if (source) {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
    }
    setSpeaking(false);
  }, []);

  useEffect(() => {
    return () => {
      sourceRef.current?.stop();
      sourceRef.current = null;
      void contextRef.current?.close().catch(() => undefined);
      contextRef.current = null;
    };
  }, []);

  const speak = useCallback(
    async (text: string, language?: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      stop();
      setError(null);
      try {
        const { pcm, sampleRate } = await synthesizeSpeech({ text: trimmed, language });
        const samples = new Int16Array(pcm);
        if (samples.length === 0) throw new Error("The voice engine returned no audio.");

        const context = contextRef.current ?? new AudioContext();
        contextRef.current = context;
        if (context.state === "suspended") await context.resume();

        const buffer = context.createBuffer(1, samples.length, sampleRate);
        const channel = buffer.getChannelData(0);
        for (let index = 0; index < samples.length; index += 1) {
          channel[index] = (samples[index] ?? 0) / 32768;
        }

        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = () => {
          if (sourceRef.current === source) {
            sourceRef.current = null;
            setSpeaking(false);
          }
        };
        sourceRef.current = source;
        setSpeaking(true);
        source.start();
      } catch (caught) {
        sourceRef.current = null;
        setSpeaking(false);
        setError(caught instanceof Error ? caught.message : "Could not play the translation.");
      }
    },
    [stop],
  );

  return { speak, stop, speaking, error };
}
