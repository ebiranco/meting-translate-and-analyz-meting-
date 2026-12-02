import {
  API_BASE_URL,
  API_PATHS,
  type HealthResponse,
  type HealthStatus,
  type OrchestratorChatResponse,
  type ProgressReportEntry,
  type ProgressSnapshot,
  type ProgressUpdate,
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
