import { Cable, CheckCircle2, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { useCallback, useMemo, useState } from "react";

import type { VoiceMeeterStatus } from "@app/shared";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useLiveSession } from "@/hooks/use-live-session";
import { fetchVoiceMeeterStatus } from "@/lib/api";
import { isVoiceMeeterLabel } from "@/lib/audio-devices";

/**
 * Cross-checks VoiceMeeter twice: browser endpoint labels (what the picker and
 * `setSinkId` can actually target) and the backend WASAPI inventory (what the
 * server-side router sees). Both must agree before routing is trustworthy.
 */
export function VoiceMeeterCheck({ className }: { className?: string }) {
  const { inputs, outputs } = useLiveSession();
  const [status, setStatus] = useState<VoiceMeeterStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const browserMatches = useMemo(
    () =>
      [...inputs, ...outputs]
        .filter((device) => isVoiceMeeterLabel(device.name))
        .map((device) => device.name),
    [inputs, outputs],
  );

  const check = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      setStatus(await fetchVoiceMeeterStatus());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not read VoiceMeeter status.");
    } finally {
      setChecking(false);
    }
  }, []);

  const wasapiDetected = status?.detected ?? false;
  const detected = browserMatches.length > 0 || wasapiDetected;
  const locked = status?.sampleRateLocked ?? false;

  return (
    <div
      className={
        className ??
        "border-border/60 bg-background/40 space-y-3 rounded-md border border-dashed px-3 py-3"
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[12px] font-medium">
            <Cable className="text-muted-foreground size-3.5" aria-hidden="true" />
            VoiceMeeter / VB-Audio
          </p>
          <p className="text-muted-foreground mt-0.5 text-[11px] leading-snug">
            Verify virtual endpoints before a call. See{" "}
            <code className="font-mono">docs/audio-setup.md</code> for the 48 kHz and Hands-Free
            setup.
          </p>
        </div>
        <Badge variant={detected ? "success" : "outline"}>
          {detected ? "Detected" : status ? "Not found" : "Unchecked"}
        </Badge>
      </div>

      <div className="space-y-1.5 text-[11px]">
        <div className="flex items-start gap-2">
          {browserMatches.length > 0 ? (
            <CheckCircle2 className="text-success mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <TriangleAlert className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="text-muted-foreground">
            <span className="text-foreground font-medium">Browser:</span>{" "}
            {browserMatches.length > 0
              ? `${browserMatches.length} endpoint(s) — ${browserMatches.join(", ")}`
              : "no virtual device labels visible. Grant microphone access and refresh."}
          </span>
        </div>

        <div className="flex items-start gap-2">
          {wasapiDetected ? (
            <CheckCircle2 className="text-success mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <TriangleAlert className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="text-muted-foreground">
            <span className="text-foreground font-medium">WASAPI:</span>{" "}
            {status
              ? wasapiDetected
                ? `${status.driver ?? "virtual driver"} · ${status.devices.length} endpoint(s)`
                : (status.detail ?? "not detected")
              : "run the check to query the backend."}
          </span>
        </div>

        {status?.detected ? (
          <div className="flex items-start gap-2">
            {locked ? (
              <CheckCircle2 className="text-success mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <TriangleAlert className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="text-muted-foreground">
              <span className="text-foreground font-medium">48 kHz lock:</span>{" "}
              {locked
                ? "all detected endpoints report 48 kHz."
                : `endpoint rate is ${status.sampleRate ? `${status.sampleRate} Hz` : "unknown"}; set it to 48 kHz.`}
            </span>
          </div>
        ) : null}

        {status?.handsFreeDevices.length ? (
          <div className="flex items-start gap-2">
            <TriangleAlert className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span className="text-muted-foreground">
              <span className="text-foreground font-medium">Hands-Free profile:</span>{" "}
              {status.handsFreeDevices.join(", ")}. Disable Hands-Free Telephony so AirPods stay
              on A2DP.
            </span>
          </div>
        ) : (
          <p className="text-muted-foreground/80 pl-5 text-[10px] leading-snug">
            Hands-Free profile cannot be detected from an endpoint until it is active; disable it
            in Windows Bluetooth settings so AirPods stay on A2DP.
          </p>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-destructive text-[10px]">
          {error}
        </p>
      ) : null}

      <Button
        variant="outline"
        size="sm"
        className="w-full"
        onClick={() => void check()}
        disabled={checking}
        aria-busy={checking}
      >
        {checking ? <Loader2 className="animate-spin" /> : <RefreshCw />}
        Check VoiceMeeter status
      </Button>
    </div>
  );
}
