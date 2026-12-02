/**
 * Wire-level domain types shared by the web UI, the Tauri shell and the API.
 *
 * These mirror the Pydantic models in apps/server/app/domain/models.py.
 * Keep both sides in sync: the backend is the source of truth for payloads.
 */

export type IsoTimestamp = string;

/** Language tags use BCP-47 (e.g. "en", "pt-BR", "ja"). */
export type LanguageTag = string;

export type ProviderLocation = "local" | "cloud" | "hybrid";

export type HealthStatus = "ok" | "degraded" | "down";

export interface AdapterInventory {
  stt: string[];
  translation: string[];
  tts: string[];
  audio_router: string[];
}

export interface HealthCheck {
  name: string;
  status: HealthStatus;
  detail?: string | null;
}

export interface HealthResponse {
  status: HealthStatus;
  service: string;
  version: string;
  environment: string;
  device: string;
  adapters: AdapterInventory;
  checks: HealthCheck[];
  timestamp: IsoTimestamp;
}

export interface TranscriptSegment {
  id: string;
  sessionId: string;
  speaker: string;
  language: LanguageTag;
  text: string;
  startMs: number;
  endMs: number;
  confidence: number | null;
  isFinal: boolean;
  createdAt?: IsoTimestamp;
}

export interface TranslationResult {
  segmentId: string;
  sourceLanguage: LanguageTag;
  targetLanguage: LanguageTag;
  sourceText: string;
  translatedText: string;
  latencyMs: number | null;
  engine: string;
}

export interface MeetingSummary {
  sessionId: string;
  title: string;
  startedAt: IsoTimestamp;
  endedAt: IsoTimestamp | null;
  participants: string[];
  summary: string;
  actionItems: ActionItem[];
  decisions: string[];
}

export interface ActionItem {
  id: string;
  text: string;
  owner: string | null;
  dueDate: string | null;
  done: boolean;
}

export interface AppSettings {
  sourceLanguage: LanguageTag;
  targetLanguage: LanguageTag;
  sttProvider: string;
  translationProvider: string;
  ttsProvider: string;
  ttsMode: "local" | "cloud-clone";
  captureSystemAudio: boolean;
  captureMicrophone: boolean;
  autoSummarize: boolean;
}

export interface ApiError {
  error: string;
  detail?: string;
  code?: string;
}

export interface ProgressSnapshot {
  phase: number;
  percentComplete: number;
  summary: string;
  updatedAt: IsoTimestamp;
}

export interface ProgressUpdate {
  phase?: number;
  percentComplete?: number;
  summary?: string;
}

export interface ProgressReportEntry {
  id: string;
  phase: number;
  percentComplete: number;
  body: string;
  createdAt: IsoTimestamp;
}

export interface OrchestratorChatRequest {
  message: string;
}

export interface OrchestratorChatResponse {
  reply: string;
  intent: string;
  progress: ProgressSnapshot;
  actions: string[];
}
