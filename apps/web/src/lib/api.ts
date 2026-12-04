import {
  API_BASE_URL,
  API_PATHS,
  type AudioDevicesResponse,
  type ConnectionTestAllResponse,
  type ConnectionTestRequest,
  type ConnectionTestResult,
  type DiagnosticsStatus,
  type ExportResponse,
  type HealthResponse,
  type HealthStatus,
  type OrchestratorChatResponse,
  type PresentationDocument,
  type ProgressReportEntry,
  type ProgressSnapshot,
  type ProgressUpdate,
  type ReportView,
  type SegmentCreate,
  type SessionCreate,
  type SessionDetail,
  type SessionView,
  type SettingsView,
  type SpeechSynthesisRequest,
  type SttTestResponse,
  type TranscriptPair,
  type VoiceMeeterStatus,
} from "@app/shared";

export interface ApiState<T> {
  status: "loading" | "ok" | "error";
  data: T | null;
  error: string | null;
  checkedAt: Date | null;
}

export async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { Accept: "application/json", ...init?.headers },
  });
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText}`);
  }
  return (await response.json()) as T;
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return fetchJson<HealthResponse>(API_PATHS.health, { signal });
}

/** Best-effort health probe that never throws. */
export async function probeHealth(signal?: AbortSignal): Promise<{
  status: HealthStatus;
  data: HealthResponse | null;
  error: string | null;
}> {
  try {
    const data = await fetchHealth(signal);
    return { status: data.status, data, error: null };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    return {
      status: "down",
      data: null,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

export function fetchProgress(signal?: AbortSignal): Promise<ProgressSnapshot> {
  return fetchJson<ProgressSnapshot>(API_PATHS.progress, { signal });
}

export function fetchProgressReports(
  limit = 10,
  signal?: AbortSignal,
): Promise<ProgressReportEntry[]> {
  return fetchJson<ProgressReportEntry[]>(`${API_PATHS.progressReports}?limit=${limit}`, {
    signal,
  });
}

export function updateProgress(update: ProgressUpdate): Promise<ProgressSnapshot> {
  return fetchJson<ProgressSnapshot>(API_PATHS.progress, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(update),
  });
}

export function sendOrchestratorMessage(message: string): Promise<OrchestratorChatResponse> {
  return fetchJson<OrchestratorChatResponse>(API_PATHS.orchestratorChat, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });
}

export function fetchAudioDevices(signal?: AbortSignal): Promise<AudioDevicesResponse> {
  return fetchJson<AudioDevicesResponse>(API_PATHS.audioDevices, { signal });
}

export function fetchVoiceMeeterStatus(signal?: AbortSignal): Promise<VoiceMeeterStatus> {
  return fetchJson<VoiceMeeterStatus>(API_PATHS.voiceMeeter, { signal });
}

export function fetchDiagnosticsStatus(signal?: AbortSignal): Promise<DiagnosticsStatus> {
  return fetchJson<DiagnosticsStatus>(API_PATHS.diagnostics, { signal });
}

/** Send a diagnostic PCM16 recording to the STT adapter. */
export async function transcribeDiagnosticAudio(
  samples: Int16Array,
  sampleRate: number,
  language?: string,
): Promise<SttTestResponse> {
  const params = new URLSearchParams({ sampleRate: String(sampleRate) });
  if (language && language !== "auto") params.set("language", language);
  const pcm = samples.buffer.slice(
    samples.byteOffset,
    samples.byteOffset + samples.byteLength,
  ) as ArrayBuffer;
  return fetchJson<SttTestResponse>(`${API_PATHS.diagnosticsStt}?${params.toString()}`, {
    method: "POST",
    headers: { "Content-Type": "audio/L16" },
    body: pcm,
  });
}

export function fetchSettings(signal?: AbortSignal): Promise<SettingsView> {
  return fetchJson<SettingsView>(API_PATHS.settings, { signal });
}

export function listTtsVoices(signal?: AbortSignal): Promise<string[]> {
  return fetchJson<{ voices: string[] }>(API_PATHS.ttsVoices, { signal }).then(
    (response) => response.voices,
  );
}

export function updateSetting(key: string, value: string): Promise<SettingsView> {
  return fetchJson<SettingsView>(`${API_PATHS.settings}/${encodeURIComponent(key)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value }),
  });
}

export function fetchTtsVoices(signal?: AbortSignal): Promise<{ voices: string[] }> {
  return fetchJson<{ voices: string[] }>(`${API_PATHS.tts}/voices`, { signal });
}

/** Upload a PDF/DOCX/Markdown/TXT deck and receive its parsed sections. */
export async function parsePresentation(file: File): Promise<PresentationDocument> {
  const body = new FormData();
  body.append("file", file, file.name);
  const response = await fetch(`${API_BASE_URL}${API_PATHS.presentationsParse}`, {
    method: "POST",
    headers: { Accept: "application/json" },
    body,
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const payload = (await response.json()) as { detail?: string };
      if (payload.detail) detail = payload.detail;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(detail);
  }
  return (await response.json()) as PresentationDocument;
}

export function testConnection(body: ConnectionTestRequest): Promise<ConnectionTestResult> {
  return fetchJson<ConnectionTestResult>(API_PATHS.connectionsTest, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function testAllConnections(): Promise<ConnectionTestAllResponse> {
  return fetchJson<ConnectionTestAllResponse>(API_PATHS.connectionsTestAll, { method: "POST" });
}

export function listSessions(signal?: AbortSignal): Promise<SessionView[]> {
  return fetchJson<SessionView[]>(API_PATHS.sessions, { signal });
}

export function createSession(body: SessionCreate = {}): Promise<SessionView> {
  return fetchJson<SessionView>(API_PATHS.sessions, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function endSession(id: string): Promise<SessionView> {
  return fetchJson<SessionView>(`${API_PATHS.sessions}/${id}/end`, { method: "POST" });
}

export function appendSegment(id: string, body: SegmentCreate): Promise<TranscriptPair> {
  return fetchJson<TranscriptPair>(`${API_PATHS.sessions}/${id}/segments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function fetchSessionDetail(id: string, signal?: AbortSignal): Promise<SessionDetail> {
  return fetchJson<SessionDetail>(`${API_PATHS.sessions}/${id}`, { signal });
}

export function generateReport(id: string): Promise<ReportView> {
  return fetchJson<ReportView>(`${API_PATHS.sessions}/${id}/report`, { method: "POST" });
}

export function fetchReport(id: string, signal?: AbortSignal): Promise<ReportView> {
  return fetchJson<ReportView>(`${API_PATHS.sessions}/${id}/report`, { signal });
}

export function exportSession(id: string): Promise<ExportResponse> {
  return fetchJson<ExportResponse>(`${API_PATHS.sessions}/${id}/export`);
}

/** Fetch raw PCM16 speech plus the sample rate the engine actually used. */
export async function synthesizeSpeech(
  body: SpeechSynthesisRequest,
  signal?: AbortSignal,
): Promise<{ pcm: ArrayBuffer; sampleRate: number }> {
  const response = await fetch(`${API_BASE_URL}${API_PATHS.ttsSpeak}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "audio/L16" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    throw new Error(`Speech request failed: ${response.status} ${response.statusText}`);
  }
  const pcm = await response.arrayBuffer();
  const sampleRate = Number(response.headers.get("X-Sample-Rate") ?? body.sampleRate ?? 22050);
  return { pcm, sampleRate: Number.isFinite(sampleRate) ? sampleRate : 22050 };
}
