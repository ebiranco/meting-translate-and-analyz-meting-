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

export type SessionStatus = "recording" | "completed";
export type DeviceKind = "input" | "output" | "loopback";

export interface DeviceInfo {
  id: string;
  name: string;
  kind: DeviceKind;
  channels: number;
  sampleRate: number;
  isDefault: boolean;
  isLoopback: boolean;
}

export interface AudioDevicesResponse {
  inputs: DeviceInfo[];
  outputs: DeviceInfo[];
  loopback: DeviceInfo[];
  available: boolean;
  detail: string | null;
}

export interface VoiceMeeterDevice {
  name: string;
  kind: DeviceKind;
  sampleRate: number;
  isLoopback: boolean;
}

/** Result of scanning WASAPI and the browser for VoiceMeeter / VB-Audio endpoints. */
export interface VoiceMeeterStatus {
  detected: boolean;
  driver: string | null;
  devices: VoiceMeeterDevice[];
  sampleRate: number | null;
  sampleRateLocked: boolean;
  targetSampleRate: number;
  handsFreeDisabled: boolean | null;
  handsFreeDevices: string[];
  detail: string | null;
}

export interface DiagnosticsStatus {
  sttAvailable: boolean;
  sttAdapter: string | null;
  sttLoaded: boolean;
  ttsAvailable: boolean;
  ttsAdapter: string | null;
  ttsLoaded: boolean;
  audioAvailable: boolean;
  detail: string | null;
}

export interface SttTestResponse {
  text: string;
  language: string;
  adapter: string;
  durationMs: number;
  latencyMs: number;
  segmentCount: number;
  detail: string | null;
}

export interface TranscriptSegmentView {
  id: string;
  sessionId: string;
  speaker: string;
  language: string;
  text: string;
  startMs: number;
  endMs: number;
  confidence: number | null;
  isFinal: boolean;
  createdAt: IsoTimestamp;
}

export interface TranscriptPair {
  segmentId: string;
  speaker: string;
  sourceLanguage: string;
  sourceText: string;
  targetLanguage: string;
  translatedText: string;
  startMs: number;
  endMs: number;
  isFinal: boolean;
}

export interface TranslationPayload {
  targetLanguage: string;
  text: string;
  engine: string;
  latencyMs: number | null;
}

/** Server -> client WebSocket message. */
export interface StreamEvent {
  type: "partial" | "final" | "error" | "ready";
  segmentId: string | null;
  text: string | null;
  language: string | null;
  startMs: number | null;
  endMs: number | null;
  confidence: number | null;
  level: number | null;
  translation: TranslationPayload | null;
  message: string | null;
}

export interface SessionCreate {
  title?: string;
  sourceLanguage?: string;
  targetLanguage?: string;
}

export interface SessionView {
  id: string;
  title: string;
  status: SessionStatus;
  sourceLanguage: string;
  targetLanguage: string;
  startedAt: IsoTimestamp;
  endedAt: IsoTimestamp | null;
  segmentCount: number;
}

export interface SegmentCreate {
  speaker?: string;
  language?: string;
  text: string;
  startMs?: number;
  endMs?: number;
  confidence?: number | null;
}

export interface ActionItemView {
  id: string;
  text: string;
  owner: string | null;
  dueDate: string | null;
  done: boolean;
}

export interface ReportView {
  id: string;
  sessionId: string;
  title: string;
  generatedAt: IsoTimestamp;
  summary: string;
  decisions: string[];
  actionItems: ActionItemView[];
  participants: string[];
  durationMs: number;
}

export interface SessionDetail {
  session: SessionView;
  pairs: TranscriptPair[];
  report: ReportView | null;
}

export interface ExportResponse {
  filename: string;
  markdown: string;
}

export type ServiceMode = "local" | "cloud";

/** Local/cloud selection per capability. */
export interface ServiceModes {
  stt: ServiceMode;
  translation: ServiceMode;
  tts: ServiceMode;
  cloning: ServiceMode;
}

export type ConnectionService = "cloning" | "tts" | "translation";

/** Which credentials are configured for a cloud capability (never the secret). */
export interface ConnectionState {
  service: ConnectionService;
  configured: boolean;
  provider: string | null;
  detail: string | null;
}

export interface SettingsView {
  ttsMode: string;
  ttsVoice: string;
  ttsLoaded: boolean;
  translatorEngine: string;
  overrides: Record<string, string>;
  modes: ServiceModes;
  connections: ConnectionState[];
}

export interface ConnectionTestRequest {
  service: ConnectionService;
  provider: string;
  apiKey?: string | null;
  baseUrl?: string | null;
  model?: string | null;
}

export interface ConnectionTestResult {
  service: string;
  provider: string;
  ok: boolean;
  status: number | null;
  latencyMs: number | null;
  detail: string;
}

export interface ConnectionTestAllResponse {
  results: ConnectionTestResult[];
  testedAt: IsoTimestamp;
}

/** One section of an uploaded presentation, with a speaking-time budget. */
export interface PresentationSection {
  id: string;
  title: string;
  level: number;
  body: string;
  keyPoints: string[];
  wordCount: number;
  budgetSeconds: number;
  startSeconds: number;
}

export type PresentationFormat = "pdf" | "docx" | "md" | "txt";

export interface PresentationDocument {
  filename: string;
  format: PresentationFormat;
  title: string;
  sections: PresentationSection[];
  wordCount: number;
  estimatedMinutes: number;
}

/** Wire payload for `POST /api/v1/tts/speak` (camelCase on the wire). */
export interface SpeechSynthesisRequest {
  text: string;
  language?: string;
  mode?: "local" | "cloud-clone";
  voiceId?: string;
  sampleRate?: number;
}
