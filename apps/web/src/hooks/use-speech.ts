import { useCallback, useEffect, useRef, useState } from "react";

import { synthesizeSpeech } from "@/lib/api";
import { playPcm16, type PlaybackHandle } from "@/lib/audio-playback";

interface SpeechState {
  /** Synthesize and play one line. Safe to call again: the previous line stops. */
  speak: (text: string, language?: string) => Promise<void>;
  stop: () => void;
  speaking: boolean;
  error: string | null;
}

/**
 * Play PCM16 from `/api/v1/tts/speak` through the selected output device.
 *
 * The backend streams raw little-endian 16-bit samples; the response headers
 * carry the sample rate. Playback uses an `<audio>` element so `setSinkId()`
 * can target AirPods or a VoiceMeeter strip instead of the OS default sink.
 */
export function useSpeech(deviceId?: string | null, volume = 1): SpeechState {
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const playbackRef = useRef<PlaybackHandle | null>(null);

  const stop = useCallback(() => {
    playbackRef.current?.stop();
    playbackRef.current = null;
    setSpeaking(false);
  }, []);

  useEffect(() => {
    return () => {
      playbackRef.current?.stop();
      playbackRef.current = null;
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

        const playback = await playPcm16(samples, sampleRate, {
          deviceId,
          volume,
          onEnded: () => {
            playbackRef.current = null;
            setSpeaking(false);
          },
        });
        playbackRef.current = playback;
        setSpeaking(true);
        if (!playback.deviceApplied) {
          setError("The selected output device could not be used; playing on the default device.");
        }
      } catch (caught) {
        playbackRef.current = null;
        setSpeaking(false);
        setError(caught instanceof Error ? caught.message : "Could not play the translation.");
      }
    },
    [deviceId, stop, volume],
  );

  return { speak, stop, speaking, error };
}
