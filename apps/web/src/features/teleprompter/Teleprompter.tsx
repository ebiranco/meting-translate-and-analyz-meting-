import { AlertTriangle, BookOpenText, FileUp, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { findCurrentLine, parseScript } from "@/features/teleprompter/fuzzy";
import { formatClock } from "@/lib/format";
import { cn } from "@/lib/utils";

const EXPECTED_MINUTES = 10;
const EXPECTED_MS = EXPECTED_MINUTES * 60_000;
const TICK_MS = 250;
/** Drift smaller than this is noise rather than useful feedback. */
const DRIFT_TOLERANCE_MS = 15_000;

type BudgetState = "ontrack" | "behind" | "ahead";

interface TeleprompterProps {
  liveText?: string;
  className?: string;
}

function budgetFor(elapsedFraction: number, matchedFraction: number): BudgetState {
  const driftMs = (matchedFraction - elapsedFraction) * EXPECTED_MS;
  if (Math.abs(driftMs) < DRIFT_TOLERANCE_MS) return "ontrack";
  return driftMs < 0 ? "behind" : "ahead";
}

function budgetLabel(state: BudgetState, elapsedFraction: number, matchedFraction: number): string {
  const driftMs = Math.round((matchedFraction - elapsedFraction) * EXPECTED_MS);
  if (state === "behind") return `Behind by ${formatClock(-driftMs)}`;
  if (state === "ahead") return `Ahead by ${formatClock(driftMs)}`;
  return "On track";
}

export function Teleprompter({ liveText = "", className }: TeleprompterProps) {
  const [script, setScript] = useState("");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);

  const lines = useMemo(() => parseScript(script), [script]);
  const linesRef = useRef(lines);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Map<number, HTMLParagraphElement>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setElapsedMs((value) => value + TICK_MS);
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    const current = linesRef.current;
    if (current.length === 0 || liveText.trim().length === 0) return;
    setCurrentIndex((previous) => findCurrentLine(current, liveText, previous));
  }, [liveText]);

  const safeIndex = lines.length === 0 ? 0 : Math.min(currentIndex, lines.length - 1);

  useEffect(() => {
    const container = scrollRef.current;
    const target = lineRefs.current.get(safeIndex);
    if (!container || !target) return;

    const top = target.offsetTop - container.clientHeight / 2 + target.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [safeIndex]);

  const elapsedFraction = elapsedMs / EXPECTED_MS;
  const matchedFraction = lines.length === 0 ? 0 : (safeIndex + 1) / lines.length;
  const budget = budgetFor(elapsedFraction, matchedFraction);

  const resetProgress = () => {
    setCurrentIndex(0);
    setElapsedMs(0);
    setRunning(false);
  };

  const handleScriptChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setScript(event.target.value);
    setCurrentIndex(0);
    setElapsedMs(0);
    setRunning(false);
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      setScript(reader.result);
      setCurrentIndex(0);
      setElapsedMs(0);
      setRunning(false);
    };
    reader.readAsText(file);
  };

  return (
    <section
      className={cn(
        "border-border/70 bg-card/40 flex min-h-0 flex-col overflow-hidden rounded-xl border",
        className,
      )}
    >
      <header className="border-border/60 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <BookOpenText className="size-4" aria-hidden="true" />
            Teleprompter
          </h2>
          <p className="text-muted-foreground mt-0.5 text-[11px]">
            {lines.length} {lines.length === 1 ? "line" : "lines"} · {EXPECTED_MINUTES} min budget
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={budget === "behind" ? "warning" : budget === "ahead" ? "default" : "success"}>
            {budget === "behind" ? (
              <AlertTriangle className="size-3" aria-hidden="true" />
            ) : null}
            {budgetLabel(budget, elapsedFraction, matchedFraction)}
          </Badge>
          <span className="border-border/70 text-muted-foreground rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums">
            {formatClock(elapsedMs)} / {formatClock(EXPECTED_MS)}
          </span>
        </div>
      </header>

      <div className="border-border/60 flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
        <Button
          size="sm"
          onClick={() => setRunning((value) => !value)}
          disabled={lines.length === 0}
        >
          {running ? <Pause /> : <Play />}
          {running ? "Pause" : "Start"}
        </Button>
        <Button variant="outline" size="sm" onClick={resetProgress}>
          <RotateCcw />
          Reset
        </Button>
        <Button variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()}>
          <FileUp />
          Upload .txt
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,text/plain"
          className="hidden"
          onChange={handleFile}
          aria-label="Upload script file"
        />
        <span className="text-muted-foreground ml-auto text-[11px]">
          {liveText.trim().length > 0 ? "Following live speech" : "Manual mode"}
        </span>
      </div>

      <div className="px-4 pt-3">
        <div
          className="bg-secondary relative h-1.5 overflow-hidden rounded-full"
          role="progressbar"
          aria-label="Elapsed time against the 10 minute budget"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(Math.min(1, elapsedFraction) * 100)}
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-200",
              budget === "behind" ? "bg-warning" : "bg-primary",
            )}
            style={{ width: `${Math.min(1, Math.max(0, elapsedFraction)) * 100}%` }}
          />
          <span
            aria-hidden="true"
            className="bg-foreground/50 absolute inset-y-0 w-0.5"
            style={{ left: `calc(${Math.min(1, Math.max(0, matchedFraction)) * 100}% - 1px)` }}
          />
        </div>
        <div className="text-muted-foreground mt-1.5 flex items-center justify-between text-[10px]">
          <span>Elapsed {formatClock(elapsedMs)}</span>
          <span>Script matched {Math.round(matchedFraction * 100)}%</span>
        </div>
      </div>

      <div className="grid min-h-0 gap-3 p-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <label className="flex min-h-0 flex-col gap-1.5">
          <span className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
            Script
          </span>
          <Textarea
            value={script}
            onChange={handleScriptChange}
            placeholder="Paste your script here. Each sentence becomes a prompt line."
            className="min-h-32 resize-none font-mono text-[12px] leading-relaxed"
            spellCheck={false}
          />
        </label>

        <div
          ref={scrollRef}
          className="border-border/60 bg-background/40 relative max-h-80 min-h-40 overflow-y-auto rounded-lg border p-3"
        >
          {lines.length === 0 ? (
            <div className="text-muted-foreground flex h-full min-h-32 flex-col items-center justify-center gap-1 px-4 text-center">
              <p className="text-sm font-medium">No script yet</p>
              <p className="max-w-64 text-[11px] leading-snug">
                Paste text or upload a .txt file to build your prompt lines.
              </p>
            </div>
          ) : (
            <ol className="space-y-1.5">
              {lines.map((line) => {
                const isCurrent = line.index === safeIndex;
                const distance = line.index - safeIndex;
                const tone = isCurrent
                  ? "border-primary/50 bg-primary/10 text-foreground font-semibold ring-1 ring-primary/40"
                  : distance < 0
                    ? distance >= -2
                      ? "text-muted-foreground opacity-70"
                      : "text-muted-foreground opacity-40"
                    : distance === 1
                      ? "text-muted-foreground"
                      : "text-muted-foreground/60";

                return (
                  <li key={line.index}>
                    <p
                      ref={(node) => {
                        if (node) lineRefs.current.set(line.index, node);
                        else lineRefs.current.delete(line.index);
                      }}
                      aria-current={isCurrent ? "step" : undefined}
                      className={cn(
                        "rounded-lg border border-transparent px-3 py-2 text-sm leading-relaxed transition-colors",
                        tone,
                      )}
                    >
                      <span className="text-muted-foreground/60 mr-2 font-mono text-[10px]">
                        {line.index + 1}
                      </span>
                      {line.text}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>

      {budget === "behind" ? (
        <p
          className="text-warning border-border/60 flex items-center gap-1.5 border-t px-4 py-2 text-[11px]"
          aria-live="polite"
        >
          <AlertTriangle className="size-3.5" aria-hidden="true" />
          You are behind the {EXPECTED_MINUTES} minute budget — consider skipping ahead.
        </p>
      ) : null}
    </section>
  );
}
