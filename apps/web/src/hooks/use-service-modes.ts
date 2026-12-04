import type { ServiceModes, SettingsView } from "@app/shared";
import { useCallback, useEffect, useState } from "react";

import { fetchSettings } from "@/lib/api";

export const DEFAULT_MODES: ServiceModes = {
  stt: "local",
  translation: "local",
  tts: "local",
  cloning: "local",
};

const EVENT = "voxlink:settings-updated";

/** Broadcast a fresh settings view to every component that shows a mode badge. */
export function announceSettings(view: SettingsView): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ServiceModes>(EVENT, { detail: view.modes }));
}

/** Local/cloud selection shared by the shell badge and the settings pane. */
export function useServiceModes(): ServiceModes {
  const [modes, setModes] = useState<ServiceModes>(DEFAULT_MODES);

  const apply = useCallback((next: ServiceModes) => setModes({ ...DEFAULT_MODES, ...next }), []);

  useEffect(() => {
    let cancelled = false;
    fetchSettings()
      .then((view) => {
        if (!cancelled) apply(view.modes);
      })
      .catch(() => {
        /* the shell keeps the local defaults while the API is offline */
      });

    const onSettings = (event: Event) => {
      const detail = (event as CustomEvent<ServiceModes>).detail;
      if (detail) apply(detail);
    };
    window.addEventListener(EVENT, onSettings);
    return () => {
      cancelled = true;
      window.removeEventListener(EVENT, onSettings);
    };
  }, [apply]);

  return modes;
}

export type { ServiceModes };
