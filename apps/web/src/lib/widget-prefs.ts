/**
 * User preferences for the floating presentation widget.
 *
 * These are presentation-only settings (font size, opacity, which panels are
 * visible) so they live in localStorage rather than the backend. The settings
 * panel and the widget are separate windows, so a BroadcastChannel (with a
 * storage-event fallback) fans changes out in real time.
 */

export type WidgetFontSize = "small" | "medium" | "large";

export interface WidgetPrefs {
  fontSize: WidgetFontSize;
  /** 50–100, percent. Lower keeps the caption from blocking the call. */
  opacity: number;
  showBudget: boolean;
  showKeyPoints: boolean;
}

export const DEFAULT_WIDGET_PREFS: WidgetPrefs = {
  fontSize: "medium",
  opacity: 100,
  showBudget: true,
  showKeyPoints: true,
};

const STORAGE_KEY = "voxlink-widget-prefs";
const CHANNEL_NAME = "voxlink-widget-prefs";
const FONT_SIZES: WidgetFontSize[] = ["small", "medium", "large"];

let channel: BroadcastChannel | null = null;
let current: WidgetPrefs = DEFAULT_WIDGET_PREFS;

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!channel) channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

function clampOpacity(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_WIDGET_PREFS.opacity;
  return Math.min(100, Math.max(50, Math.round(parsed)));
}

/** Coerce anything read from storage into a complete, valid prefs object. */
export function normalizeWidgetPrefs(value: unknown): WidgetPrefs {
  const raw = (value ?? {}) as Partial<Record<keyof WidgetPrefs, unknown>>;
  const fontSize = FONT_SIZES.includes(raw.fontSize as WidgetFontSize)
    ? (raw.fontSize as WidgetFontSize)
    : DEFAULT_WIDGET_PREFS.fontSize;
  return {
    fontSize,
    opacity: clampOpacity(raw.opacity),
    showBudget:
      typeof raw.showBudget === "boolean" ? raw.showBudget : DEFAULT_WIDGET_PREFS.showBudget,
    showKeyPoints:
      typeof raw.showKeyPoints === "boolean"
        ? raw.showKeyPoints
        : DEFAULT_WIDGET_PREFS.showKeyPoints,
  };
}

export function readWidgetPrefs(): WidgetPrefs {
  if (typeof window === "undefined") return DEFAULT_WIDGET_PREFS;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return current;
    current = normalizeWidgetPrefs(JSON.parse(stored));
    return current;
  } catch {
    return current;
  }
}

/** Merge, persist and broadcast a preference change. Returns the merged value. */
export function publishWidgetPrefs(patch: Partial<WidgetPrefs>): WidgetPrefs {
  current = normalizeWidgetPrefs({ ...current, ...patch });
  if (typeof window === "undefined") return current;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    /* storage can be unavailable in some webviews */
  }

  getChannel()?.postMessage(current);
  return current;
}

export function subscribeWidgetPrefs(listener: (prefs: WidgetPrefs) => void): () => void {
  if (typeof window === "undefined") return () => undefined;

  const onMessage = (event: MessageEvent<WidgetPrefs>) => {
    if (!event.data) return;
    current = normalizeWidgetPrefs(event.data);
    listener(current);
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      current = normalizeWidgetPrefs(JSON.parse(event.newValue));
      listener(current);
    } catch {
      /* ignore malformed payloads */
    }
  };

  const bus = getChannel();
  bus?.addEventListener("message", onMessage);
  window.addEventListener("storage", onStorage);
  listener(readWidgetPrefs());

  return () => {
    bus?.removeEventListener("message", onMessage);
    window.removeEventListener("storage", onStorage);
  };
}
