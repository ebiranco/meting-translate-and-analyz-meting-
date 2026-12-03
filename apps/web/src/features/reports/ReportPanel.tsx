import { Download, FileText, Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ReportView, SessionView, TranscriptPair } from "@app/shared";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { BilingualReport } from "@/features/reports/BilingualReport";
import { useLiveSession } from "@/hooks/use-live-session";
import {
  exportSession,
  fetchSessionDetail,
  generateReport,
  listSessions,
} from "@/lib/api";

function downloadMarkdown(filename: string, markdown: string) {
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Session history + side-by-side bilingual transcript and Summarizer report. */
export function ReportPanel({ className }: { className?: string }) {
  const { session: liveSession } = useLiveSession();
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [session, setSession] = useState<SessionView | null>(null);
  const [pairs, setPairs] = useState<TranscriptPair[]>([]);
  const [report, setReport] = useState<ReportView | null>(null);
  const [loading, setLoading] = useState(false);
  const [listing, setListing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const loadSessions = useCallback(async () => {
    setListing(true);
    try {
      const next = await listSessions();
      setSessions(next);
      setSelectedId((current) => current ?? liveSession?.id ?? next[0]?.id ?? null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load sessions");
    } finally {
      setListing(false);
    }
  }, [liveSession?.id]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (!liveSession) return;
    setSessions((current) =>
      current.some((item) => item.id === liveSession.id) ? current : [liveSession, ...current],
    );
    setSelectedId((current) => current ?? liveSession.id);
  }, [liveSession]);

  useEffect(() => {
    if (!selectedId) {
      setSession(null);
      setPairs([]);
      setReport(null);
      return;
    }
    const request = requestRef.current + 1;
    requestRef.current = request;
    setLoading(true);
    setError(null);

    fetchSessionDetail(selectedId)
      .then((detail) => {
        if (requestRef.current !== request) return;
        setSession(detail.session);
        setPairs(detail.pairs);
        setReport(detail.report);
      })
      .catch((caught: unknown) => {
        if (requestRef.current !== request) return;
        setError(caught instanceof Error ? caught.message : "Could not load the session");
      })
      .finally(() => {
        if (requestRef.current === request) setLoading(false);
      });
  }, [selectedId]);

  const handleGenerate = useCallback(async () => {
    if (!selectedId || generating) return;
    setGenerating(true);
    setError(null);
    try {
      const next = await generateReport(selectedId);
      setReport(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not generate the report");
    } finally {
      setGenerating(false);
    }
  }, [generating, selectedId]);

  const handleExport = useCallback(async () => {
    if (!selectedId || exporting) return;
    setExporting(true);
    setError(null);
    try {
      const result = await exportSession(selectedId);
      downloadMarkdown(result.filename, result.markdown);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not export the meeting");
    } finally {
      setExporting(false);
    }
  }, [exporting, selectedId]);

  const options = useMemo(
    () => sessions.filter((item, index, all) => all.findIndex((s) => s.id === item.id) === index),
    [sessions],
  );

  return (
    <section className={["flex min-h-0 min-w-0 flex-1 flex-col gap-4 p-4", className ?? ""].join(" ")}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <FileText className="size-4" aria-hidden="true" />
            Meeting report
            <Badge variant="outline">bilingual</Badge>
          </h1>
          <p className="text-muted-foreground mt-0.5 text-xs">
            Side-by-side original and translated transcript, decisions and action items.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <SelectField
            label="Session"
            value={selectedId ?? ""}
            onChange={(event) => setSelectedId(event.target.value || null)}
            disabled={options.length === 0 || listing}
            className="w-64"
          >
            {options.length === 0 ? <option value="">No meetings recorded</option> : null}
            {options.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title} · {item.segmentCount} lines
              </option>
            ))}
          </SelectField>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadSessions()}
            disabled={listing}
            aria-label="Refresh session list"
          >
            {listing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Refresh
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleExport()}
            disabled={!report || exporting}
            aria-label="Download the report as Markdown"
          >
            {exporting ? <Loader2 className="animate-spin" /> : <Download />}
            Download
          </Button>
        </div>
      </header>

      <div className="border-border/70 glass-panel min-h-0 flex-1 overflow-auto rounded-xl border p-4">
        {options.length === 0 && !loading ? (
          <div className="text-muted-foreground flex h-full min-h-48 flex-col items-center justify-center gap-2 text-center">
            <span className="border-border/70 bg-muted/40 grid size-10 place-items-center rounded-full border border-dashed">
              <FileText className="size-4" aria-hidden="true" />
            </span>
            <p className="text-sm font-medium">No meetings yet</p>
            <p className="max-w-72 text-[11px] leading-snug">
              Start a live session, then come back here to generate the bilingual report.
            </p>
          </div>
        ) : (
          <BilingualReport
            session={session}
            pairs={pairs}
            report={report}
            loading={generating || (loading && pairs.length === 0)}
            error={error}
            onGenerateReport={() => void handleGenerate()}
            onExport={() => void handleExport()}
            exporting={exporting}
          />
        )}
      </div>
    </section>
  );
}
