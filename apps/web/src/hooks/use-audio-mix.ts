/** Persisted Original / Translated mix levels used by previews and TTS playback. */

import { useCallback, useState } from "react";

export interface AudioMixState {
  original: number;
  translated: number;
  setOriginal: (value: number) => void;
  setTranslated: (value: number) => void;
}

export const MIX_STORAGE_KEYS = {
  original: "voxlink.audio.mix.original",
  translated: "voxlink.audio.mix.translated",
} as const;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function readLevel(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clamp01(parsed) : fallback;
  } catch {
    return fallback;
  }
}

function writeLevel(key: string, value: number): void {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    /* storage disabled: keep the value in memory */
  }
}

export function useAudioMix(): AudioMixState {
  const [original, setOriginalState] = useState(() => readLevel(MIX_STORAGE_KEYS.original, 0.6));
  const [translated, setTranslatedState] = useState(() =>
    readLevel(MIX_STORAGE_KEYS.translated, 1),
  );

  const setOriginal = useCallback((value: number) => {
    const next = clamp01(value);
    setOriginalState(next);
    writeLevel(MIX_STORAGE_KEYS.original, next);
  }, []);

  const setTranslated = useCallback((value: number) => {
    const next = clamp01(value);
    setTranslatedState(next);
    writeLevel(MIX_STORAGE_KEYS.translated, next);
  }, []);

  return { original, translated, setOriginal, setTranslated };
}
