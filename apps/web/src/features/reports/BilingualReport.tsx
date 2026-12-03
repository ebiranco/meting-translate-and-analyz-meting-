import {
  AlertTriangle,
  Download,
  Gavel,
  ListChecks,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";

import type { ReportView, SessionView, TranscriptPair } from "@app/shared";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatClock, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

interface BilingualReportProps {
  session: SessionView | null;
  pairs: TranscriptPair[];
  report: ReportView | null;
  loading: boolean;
  error: string | null;
  onGenerateReport: () => void;
  onExport: () => void;
  exporting?: boolean;
  className?: string;
}

function durationMs(session: SessionView | null, report: ReportView | null): number {
  if (report) return report.durationMs;
  if (!session?.endedAt) return 0;

  const start = Date.parse(session.startedAt);
  const end = Date.parse(session.endedAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return end - start;
}

export function BilingualReport({
  session,
  pairs,
  report,
  loading,
  error,
  onGenerateReport,
  onExport,
  exporting = false,
  className,
}: BilingualReportProps) {
  const title = report?.title ?? session?.title ?? "Meeting report";
  const participants = report?.participants ?? [];
  const duration = durationMs(session, report);

  const status =
    session?.status === "recording"
      ? ({ variant: "warning", label: "Recording" } as const)
      : session?.status === "completed"
        ? ({ variant: "success", label: "Completed" } as const)
        : ({ variant: "outline", label: "No session" } as const);

  const summary = report?.summary.trim() ?? "";

  return (
    <section className={cn("flex min-h-0 flex-col gap-4", className)}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            {title}
            <Badge variant={status.variant}>{status.label}</Badge>
          </h2>
          <p className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
            <span className="font-mono tabular-nums">{formatClock(duration)}</span>
            <span>
              {pairs.length} {pairs.length === 1 ? "segment" : "segments"}
            </span>
            {participants.length > 0 ? (
              <span>
                {participants.length} {participants.length === 1 ? "participant" : "participants"}
              </span>
            ) : null}
            {report ? <span>Generated {formatRelative(report.generatedAt)}</span> : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={onGenerateReport}
            disabled={!session || loading || exporting}
            aria-busy={loading}
          >
            {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {loading ? "Generating…" : "Generate report"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onExport}
            disabled={!report || loading || exporting}
            aria-busy={exporting}
          >
            {exporting ? <Loader2 className="animate-spin" /> : <Download />}
            {exporting ? "Exporting…" : "Export Markdown"}
          </Button>
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px]"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 leading-snug">{error}</span>
        </div>
      ) : null}

      {loading ? (
        <p role="status" className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          Summarising the meeting transcript…
        </p>
      ) : null}

      <div className="border-border/70 min-h-0 overflow-auto rounded-lg border">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-card sticky top-0 z-10">
            <tr>
              <th
                scope="col"
                className="border-border/60 text-muted-foreground w-1/2 border-b px-3 py-2 text-[11px] font-medium tracking-wide uppercase"
              >
                Source · {session?.sourceLanguage ?? "—"}
              </th>
              <th
                scope="col"
                className="border-border/60 text-muted-foreground border-b px-3 py-2 text-[11px] font-medium tracking-wide uppercase"
              >
                Translation · {session?.targetLanguage ?? "—"}
              </th>
            </tr>
          </thead>
          <tbody>
            {pairs.length === 0 ? (
              <tr>
                <td colSpan={2} className="text-muted-foreground px-3 py-6 text-center text-[13px]">
                  {loading ? "Waiting for transcript segments…" : "No transcript segments recorded."}
                </td>
              </tr>
            ) : (
              pairs.map((pair) => (
                <tr
                  key={pair.segmentId}
                  className="border-border/40 hover:bg-muted/30 border-b align-top transition-colors last:border-b-0"
                >
                  <td className="w-1/2 px-3 py-2.5">
                    <div className="text-muted-foreground mb-1 flex flex-wrap items-center gap-2 text-[10px]">
                      <span className="text-foreground/80 font-medium">{pair.speaker}</span>
                      <Badge variant="outline" className="px-1 py-0 text-[9px] uppercase">
                        {pair.sourceLanguage}
                      </Badge>
                      <span className="font-mono tabular-nums">{formatClock(pair.startMs)}</span>
                    </div>
                    <p className="text-foreground leading-relaxed">{pair.sourceText}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="text-muted-foreground mb-1 flex flex-wrap items-center gap-2 text-[10px]">
                      <Badge variant="outline" className="px-1 py-0 text-[9px] uppercase">
                        {pair.targetLanguage}
                      </Badge>
                      <span className="font-mono tabular-nums">{formatClock(pair.endMs)}</span>
                    </div>
                    <p className="text-muted-foreground leading-relaxed">{pair.translatedText}</p>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="border-border/70 bg-card/50 rounded-lg border p-3 lg:col-span-2">
          <h3 className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-medium tracking-wide uppercase">
            <Sparkles className="size-3.5" aria-hidden="true" />
            Summary
          </h3>
          <p className="mt-1.5 text-[13px] leading-relaxed">
            {summary.length > 0
              ? report?.summary
              : "No summary yet — generate a report to turn the transcript into notes."}
          </p>
        </section>

        <section className="border-border/70 bg-card/50 rounded-lg border p-3">
          <h3 className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-medium tracking-wide uppercase">
            <Gavel className="size-3.5" aria-hidden="true" />
            Decisions
          </h3>
          {report && report.decisions.length > 0 ? (
            <ul className="mt-1.5 space-y-1.5">
              {report.decisions.map((decision, index) => (
                <li key={`decision-${index}`} className="flex gap-2 text-[13px] leading-snug">
                  <span className="bg-primary/60 mt-1.5 size-1.5 shrink-0 rounded-full" />
                  <span>{decision}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground mt-1.5 text-[13px]">No decisions recorded.</p>
          )}
        </section>

        <section className="border-border/70 bg-card/50 rounded-lg border p-3">
          <h3 className="text-muted-foreground flex items-center gap-1.5 text-[11px] font-medium tracking-wide uppercase">
            <ListChecks className="size-3.5" aria-hidden="true" />
            Action items
          </h3>
          {report && report.actionItems.length > 0 ? (
            <ul className="mt-1.5 space-y-2">
              {report.actionItems.map((item) => (
                <li key={item.id} className="flex items-start gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={item.done}
                    disabled
                    readOnly
                    aria-label={item.done ? `Done: ${item.text}` : `Open: ${item.text}`}
                    className="accent-primary mt-0.5 size-3.5 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "leading-snug",
                        item.done && "text-muted-foreground line-through",
                      )}
                    >
                      {item.text}
                    </p>
                    {item.owner || item.dueDate ? (
                      <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                        {item.owner ? <Badge variant="secondary">{item.owner}</Badge> : null}
                        {item.dueDate ? (
                          <span className="font-mono">due {item.dueDate}</span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground mt-1.5 text-[13px]">No action items recorded.</p>
          )}
        </section>
      </div>
    </section>
  );
}
