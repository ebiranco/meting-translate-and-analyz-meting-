import { useCallback, useEffect, useRef, useState } from "react";

import type { HealthResponse } from "@app/shared";

import { probeHealth, type ApiState } from "@/lib/api";

const POLL_INTERVAL_MS = 15_000;

export interface HealthState extends ApiState<HealthResponse> {
  refresh: () => void;
}

/**
 * Polls the FastAPI health endpoint. Phase 1 is expected to report healthy with
 * an empty adapter inventory; an offline API degrades gracefully in the UI.
 */
export function useHealth(): HealthState {
  const [state, setState] = useState<ApiState<HealthResponse>>({
    status: "loading",
    data: null,
    error: null,
    checkedAt: null,
  });
  const mounted = useRef(true);
  const controller = useRef<AbortController | null>(null);

  const check = useCallback(async () => {
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;

    try {
      const result = await probeHealth(next.signal);
      if (!mounted.current) return;
      setState({
        status: result.error ? "error" : "ok",
        data: result.data,
        error: result.error,
        checkedAt: new Date(),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (!mounted.current) return;
      setState({
        status: "error",
        data: null,
        error: error instanceof Error ? error.message : "Unknown error",
        checkedAt: new Date(),
      });
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void check();
    const timer = window.setInterval(() => void check(), POLL_INTERVAL_MS);

    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      controller.current?.abort();
    };
  }, [check]);

  const refresh = useCallback(() => {
    void check();
  }, [check]);

  return { ...state, refresh };
}
