/** Constants shared by every app in the monorepo. */

export const APP_NAME = "VoxLink";
export const APP_VERSION = "0.1.0";

/** Local FastAPI backend. Keep in sync with apps/server/app/core/config.py. */
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";

export const API_PATHS = {
  health: "/api/v1/health",
  stt: "/api/v1/stt",
  sttStream: "/api/v1/stt/stream",
  translation: "/api/v1/translation",
  tts: "/api/v1/tts",
  ttsSpeak: "/api/v1/tts/speak",
  ttsVoices: "/api/v1/tts/voices",
  audioDevices: "/api/v1/audio/devices",
  voiceMeeter: "/api/v1/audio/voicemeeter",
  diagnostics: "/api/v1/diagnostics",
  diagnosticsStt: "/api/v1/diagnostics/stt",
  sessions: "/api/v1/sessions",
  progress: "/api/v1/progress",
  progressReports: "/api/v1/progress/reports",
  orchestratorChat: "/api/v1/orchestrator/chat",
  settings: "/api/v1/settings",
  presentationsParse: "/api/v1/presentations/parse",
  connections: "/api/v1/connections",
  connectionsTest: "/api/v1/connections/test",
  connectionsTestAll: "/api/v1/connections/test-all",
} as const;

/** Absolute WebSocket URL for a backend path, derived from the HTTP base URL. */
export function apiWebSocketUrl(path: string): string {
  return `${API_BASE_URL.replace(/^http/, "ws")}${path}`;
}

/** Audio capture defaults. 16 kHz mono PCM16 is what faster-whisper expects. */export const AUDIO = {
  sampleRate: 16_000,
  channels: 1,
  frameDurationMs: 20,
  bitsPerSample: 16,
} as const;

export const SUPPORTED_LANGUAGES = [
  { code: "auto", label: "Auto-detect" },
  { code: "en", label: "English" },
  { code: "pt-BR", label: "Português (BR)" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "it", label: "Italiano" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "zh", label: "中文" },
] as const;

export const TRANSLATION_TARGETS = SUPPORTED_LANGUAGES.filter((l) => l.code !== "auto");

/** CPU-only profiles for the iMac 2011 / Windows 10 target hardware. */
export const STT_PROFILES = {
  low: { model: "tiny", computeType: "int8", cpuThreads: 2 },
  balanced: { model: "small", computeType: "int8", cpuThreads: 4 },
  quality: { model: "medium", computeType: "int8", cpuThreads: 4 },
} as const;

export const DEFAULT_SETTINGS = {
  sourceLanguage: "auto",
  targetLanguage: "en",
  sttProvider: "faster-whisper",
  translationProvider: "local-mt",
  ttsProvider: "piper",
  ttsMode: "local",
  captureSystemAudio: true,
  captureMicrophone: true,
  autoSummarize: false,
} as const;
