/**
 * Cross-window bus for the floating call widget.
 *
 * The widget is a second WebviewWindow with its own React tree, so React state
 * cannot be shared. The main window publishes a compact, serialisable snapshot
 * over BroadcastChannel (with a localStorage fallback for older WebViews) and
 * the widget mirrors it. This keeps the bus transport-only: no engine or API
 * code lives here.
 */

export interface WidgetKeyPoint {
  text: string;
  covered: boolean;
}

export interface WidgetSnapshot {
  liveText: string;
  translation: string;
  sourceLanguage: string;
  targetLanguage: string;
  recording: boolean;
  sectionTitle: string | null;
  sectionIndex: number;
  sectionCount: number;
  sectionRemainingSeconds: number | null;
  sectionBudgetSeconds: number | null;
  keyPoints: WidgetKeyPoint[];
  nextPoint: string | null;
  /** Teleprompter playback state, mirrored so the widget can show play/pause. */
  running: boolean;
  updatedAt: number;
}

/**
 * Commands travel the other way: the widget is a separate window, so its
 * transport buttons post an intent and the main window applies it to the
 * teleprompter. Messages are transport-only, exactly like the snapshot bus.
 */
export type WidgetCommand =
  | { type: "toggle-play" }
  | { type: "next-section" }
  | { type: "prev-section" }
  | { type: "restart" };

const CHANNEL_NAME = "voxlink-widget";
const COMMAND_CHANNEL = "voxlink-widget-command";
const STORAGE_KEY = "voxlink-widget-snapshot";

export const EMPTY_SNAPSHOT: WidgetSnapshot = {
  liveText: "",
  translation: "",
  sourceLanguage: "auto",
  targetLanguage: "en",
  recording: false,
  sectionTitle: null,
  sectionIndex: 0,
  sectionCount: 0,
  sectionRemainingSeconds: null,
  sectionBudgetSeconds: null,
  keyPoints: [],
  nextPoint: null,
  running: false,
  updatedAt: 0,
};

let channel: BroadcastChannel | null = null;
let current: WidgetSnapshot = EMPTY_SNAPSHOT;

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!channel) channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

function safeParse(value: string | null): WidgetSnapshot | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<WidgetSnapshot>;
    return { ...EMPTY_SNAPSHOT, ...parsed };
  } catch {
    return null;
  }
}

export function readWidgetSnapshot(): WidgetSnapshot {
  if (typeof window === "undefined") return EMPTY_SNAPSHOT;
  try {
    return safeParse(window.localStorage.getItem(STORAGE_KEY)) ?? current;
  } catch {
    return current;
  }
}

/** Merge a partial update, then fan it out to every open widget. */
export function publishWidget(patch: Partial<WidgetSnapshot>): WidgetSnapshot {
  current = { ...current, ...patch, updatedAt: Date.now() };
  if (typeof window === "undefined") return current;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    /* storage can be unavailable in some webviews */
  }

  getChannel()?.postMessage(current);
  return current;
}

export function subscribeWidget(listener: (snapshot: WidgetSnapshot) => void): () => void {
  if (typeof window === "undefined") return () => undefined;

  const onMessage = (event: MessageEvent<WidgetSnapshot>) => {
    if (!event.data) return;
    current = { ...EMPTY_SNAPSHOT, ...event.data };
    listener(current);
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    const next = safeParse(event.newValue);
    if (next) {
      current = next;
      listener(current);
    }
  };

  const bus = getChannel();
  bus?.addEventListener("message", onMessage);
  window.addEventListener("storage", onStorage);
  listener(readWidgetSnapshot());

  return () => {
    bus?.removeEventListener("message", onMessage);
    window.removeEventListener("storage", onStorage);
  };
}

/** Idempotent reset used when a session ends. */
export function resetWidget(): void {
  publishWidget({
    liveText: "",
    translation: "",
    recording: false,
  });
}

const CLOSE_CHANNEL = "voxlink-widget-closed";

/** Tell the main window that the widget closed itself, so its toggle resets. */
export function announceWidgetClosed(): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CLOSE_CHANNEL);
  channel.postMessage(true);
  channel.close();
}

export function onWidgetClosed(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return () => undefined;
  }
  const channel = new BroadcastChannel(CLOSE_CHANNEL);
  const handler = () => listener();
  channel.addEventListener("message", handler);
  return () => {
    channel.removeEventListener("message", handler);
    channel.close();
  };
}

/** Post a transport intent from the widget window to the main window. */
export function sendWidgetCommand(command: WidgetCommand): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(COMMAND_CHANNEL);
  channel.postMessage(command);
  channel.close();
}

/** Listen for transport intents inside the main window. */
export function onWidgetCommand(listener: (command: WidgetCommand) => void): () => void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return () => undefined;
  }
  const channel = new BroadcastChannel(COMMAND_CHANNEL);
  const handler = (event: MessageEvent<WidgetCommand>) => {
    if (!event.data || typeof event.data.type !== "string") return;
    listener(event.data);
  };
  channel.addEventListener("message", handler);
  return () => {
    channel.removeEventListener("message", handler);
    channel.close();
  };
}
