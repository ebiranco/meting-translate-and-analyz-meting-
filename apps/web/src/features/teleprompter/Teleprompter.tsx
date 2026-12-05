import {
  AlertTriangle,
  BookOpenText,
  Check,
  ChevronRight,
  Circle,
  Clock3,
  FileUp,
  Lightbulb,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";

import type { PresentationDocument, PresentationSection } from "@app/shared";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { matchScore, normalizeTokens, parseScript } from "@/features/teleprompter/fuzzy";
import { parsePresentation } from "@/lib/api";
import { formatClock } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { publishWidget, onWidgetCommand } from "@/lib/widget-bus";

const TICK_MS = 250;
const DRIFT_TOLERANCE_S = 15;
const MANUAL_SECTION_LINES = 6;
const WORDS_PER_MINUTE = 150;

type BudgetState = "ontrack" | "behind" | "ahead";

interface TeleprompterProps {
  liveText?: string;
  className?: string;
}

function budgetFor(words: number): number {
  return Math.max(15, Math.round((words / WORDS_PER_MINUTE) * 60));
}

function sectionsFromLines(lines: Array<{ text: string }>): PresentationSection[] {
  const sections: PresentationSection[] = [];
  let startSeconds = 0;

  for (let index = 0; index < lines.length; index += MANUAL_SECTION_LINES) {
    const chunk = lines.slice(index, index + MANUAL_SECTION_LINES);
    if (chunk.length === 0) continue;
    const body = chunk.map((line) => line.text).join(" ");
    const words = normalizeTokens(body).length;
    const budget = budgetFor(words);
    sections.push({
      id: `manual-${sections.length}`,
      title: chunk[0]?.text.slice(0, 64) || `Section ${sections.length + 1}`,
      level: 2,
      body,
      keyPoints: [],
      wordCount: words,
      budgetSeconds: budget,
      startSeconds,
    });
    startSeconds += budget;
  }

  return sections;
}

function pointCoverage(point: string, spoken: string): number {
  const expected = normalizeTokens(point);
  if (expected.length === 0) return 1;
  const spokenTokens = normalizeTokens(spoken);
  if (spokenTokens.length === 0) return 0;
  const spokenSet = new Set(spokenTokens);
  let hit = 0;
  for (const token of expected) {
    if (spokenSet.has(token)) hit += 1;
    else if (spokenTokens.some((candidate) => candidate.length > 3 && candidate.startsWith(token.slice(0, 4))))
      hit += 1;
  }
  return hit / expected.length;
}

function scoreSection(section: PresentationSection, spokenTokens: string[]): number {
  return matchScore(
    {
      index: 0,
      text: `${section.title} ${section.body}`,
      words: normalizeTokens(`${section.title} ${section.body}`),
    },
    spokenTokens,
  );
}

export function Teleprompter({ liveText = "", className }: TeleprompterProps) {
  const { t } = useI18n();
  const [script, setScript] = useState("");
  const [document, setDocument] = useState<PresentationDocument | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [parsing, setParsing] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileNote, setFileNote] = useState<string | null>(null);

  const lines = useMemo(() => parseScript(script), [script]);
  const sections = useMemo(
    () => (document ? document.sections : sectionsFromLines(lines)),
    [document, lines],
  );
  const sectionsRef = useRef(sections);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);
  /** Manual widget jumps win over live-speech auto-follow for a few seconds. */
  const manualHoldRef = useRef(0);
  const indexRef = useRef(0);

  useEffect(() => {
    sectionsRef.current = sections;
  }, [sections]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setElapsedMs((value) => value + TICK_MS), TICK_MS);
    return () => window.clearInterval(timer);
  }, [running]);

  useEffect(() => {
    const current = sectionsRef.current;
    if (current.length === 0 || liveText.trim().length === 0) return;
    if (Date.now() < manualHoldRef.current) return;
    const tokens = normalizeTokens(liveText);
    if (tokens.length === 0) return;
    let best = currentIndex;
    let bestScore = 0.22;
    for (let index = 0; index < current.length; index += 1) {
      const score = scoreSection(current[index], tokens);
      if (score > bestScore) {
        bestScore = score;
        best = index;
      }
    }
    if (best !== currentIndex) setCurrentIndex(best);
  }, [currentIndex, liveText]);

  const safeIndex = sections.length === 0 ? 0 : Math.min(currentIndex, sections.length - 1);
  const currentSection = sections[safeIndex];

  indexRef.current = safeIndex;

  /**
   * Jump to a section and restart its budget. Used by the widget transport
   * buttons; the short manual hold stops speech matching from snapping back.
   */
  const jumpToSection = (index: number) => {
    const list = sectionsRef.current;
    if (list.length === 0) return;
    const target = Math.min(list.length - 1, Math.max(0, index));
    manualHoldRef.current = Date.now() + 6000;
    indexRef.current = target;
    setCurrentIndex(target);
    setElapsedMs(Math.round((list[target]?.startSeconds ?? 0) * 1000));
  };

  useEffect(() => {
    return onWidgetCommand((command) => {
      if (command.type === "toggle-play") {
        setRunning((value) => !value);
      } else if (command.type === "next-section") {
        jumpToSection(indexRef.current + 1);
      } else if (command.type === "prev-section") {
        jumpToSection(indexRef.current - 1);
      } else if (command.type === "restart") {
        manualHoldRef.current = Date.now() + 6000;
        setCurrentIndex(0);
        setElapsedMs(0);
      }
    });
    // jumpToSection only reads refs and setters, so the handler stays stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const container = scrollRef.current;
    const target = sectionRefs.current.get(safeIndex);
    if (!container || !target) return;
    const top = target.offsetTop - container.clientHeight / 2 + target.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [safeIndex]);

  const totalSeconds = useMemo(
    () => sections.reduce((total, section) => total + section.budgetSeconds, 0),
    [sections],
  );
  const elapsedSeconds = elapsedMs / 1000;
  const expectedIndex = useMemo(() => {
    if (sections.length === 0) return 0;
    for (let index = sections.length - 1; index >= 0; index -= 1) {
      if (elapsedSeconds >= sections[index].startSeconds) return index;
    }
    return 0;
  }, [elapsedSeconds, sections]);

  const driftSeconds = currentSection
    ? elapsedSeconds - (currentSection.startSeconds + currentSection.budgetSeconds)
    : 0;
  const budget: BudgetState =
    driftSeconds > DRIFT_TOLERANCE_S
      ? "behind"
      : driftSeconds < -DRIFT_TOLERANCE_S && safeIndex > expectedIndex
        ? "ahead"
        : "ontrack";

  const sectionRemaining = currentSection
    ? Math.max(0, currentSection.budgetSeconds - (elapsedSeconds - currentSection.startSeconds))
    : 0;

  const coverage = useMemo(() => {
    if (!currentSection) return [];
    return currentSection.keyPoints.map((point) => ({
      text: point,
      ratio: pointCoverage(point, liveText),
    }));
  }, [currentSection, liveText]);

  const nextPoint = coverage.find((point) => point.ratio < 0.6)?.text ?? coverage[0]?.text;

  useEffect(() => {
    publishWidget({
      sectionTitle: currentSection?.title ?? null,
      sectionIndex: safeIndex,
      sectionCount: sections.length,
      sectionRemainingSeconds: currentSection ? Math.round(sectionRemaining) : null,
      sectionBudgetSeconds: currentSection ? Math.round(currentSection.budgetSeconds) : null,
      keyPoints: coverage.map((point) => ({ text: point.text, covered: point.ratio >= 0.6 })),
      nextPoint: nextPoint ?? null,
      running,
    });
  }, [coverage, currentSection, nextPoint, running, safeIndex, sectionRemaining, sections.length]);

  const resetProgress = () => {
    setCurrentIndex(0);
    setElapsedMs(0);
    setRunning(false);
  };

  const handleScriptChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setScript(event.target.value);
    setDocument(null);
    setCurrentIndex(0);
    setElapsedMs(0);
    setRunning(false);
    setFileNote(null);
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setFileError(null);
    setFileNote(null);
    const name = file.name.toLowerCase();
    const needsParser = /\.(pdf|docx|md|markdown)$/.test(name);

    if (needsParser) {
      setParsing(true);
      try {
        const parsed = await parsePresentation(file);
        setDocument(parsed);
        setScript(parsed.sections.map((section) => `${section.title}\n${section.body}`).join("\n\n"));
        setCurrentIndex(0);
        setElapsedMs(0);
        setRunning(false);
        setFileNote(
          t("tele.uploaded", {
            name: parsed.filename,
            sections: parsed.sections.length,
            minutes: parsed.estimatedMinutes,
          }),
        );
      } catch (caught) {
        setFileError(caught instanceof Error ? caught.message : t("tele.parseError"));
      } finally {
        setParsing(false);
      }
      return;
    }

    if (!/\.txt$/.test(name)) {
      setFileError(t("tele.unsupported"));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      setScript(reader.result);
      setDocument(null);
      setCurrentIndex(0);
      setElapsedMs(0);
      setRunning(false);
    };
    reader.readAsText(file);
  };

  const budgetLabel =
    budget === "behind"
      ? t("tele.behind", { time: formatClock(Math.max(0, driftSeconds) * 1000) })
      : budget === "ahead"
        ? t("tele.ahead", { time: formatClock(Math.max(0, -driftSeconds) * 1000) })
        : t("tele.onTrack");

  return (
    <section
      className={cn(
        "glass-strong enter-up flex min-h-0 flex-col overflow-hidden rounded-2xl border",
        className,
      )}
    >
      <header className="border-border/50 sheen-top flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <BookOpenText className="text-primary size-4" aria-hidden="true" />
            {t("tele.title")}
            {document ? (
              <Badge variant="secondary" className="px-1.5 py-0 text-[9px] uppercase">
                {document.format}
              </Badge>
            ) : null}
          </h2>
          <p className="text-muted-foreground mt-0.5 text-[11px]">
            {sections.length > 0
              ? `${t("tele.sections", { count: sections.length })} · ${t("tele.budget", {
                  minutes: Math.max(1, Math.round(totalSeconds / 60)),
                })}`
              : t("tele.uploadHint")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={budget === "behind" ? "warning" : budget === "ahead" ? "default" : "success"}
          >
            {budget === "behind" ? (
              <AlertTriangle className="size-3" aria-hidden="true" />
            ) : budget === "ahead" ? (
              <Sparkles className="size-3" aria-hidden="true" />
            ) : (
              <Check className="size-3" aria-hidden="true" />
            )}
            {budgetLabel}
          </Badge>
          <span className="border-border/70 bg-background/40 text-muted-foreground rounded-lg border px-2 py-1 font-mono text-[11px] tabular-nums">
            {formatClock(elapsedMs)} / {formatClock(totalSeconds * 1000)}
          </span>
        </div>
      </header>

      <div className="border-border/50 flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
        <Button size="sm" onClick={() => setRunning((value) => !value)} disabled={lines.length === 0}>
          {running ? <Pause /> : <Play />}
          {running ? t("tele.pause") : t("tele.start")}
        </Button>
        <Button variant="outline" size="sm" onClick={resetProgress}>
          <RotateCcw />
          {t("tele.reset")}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => fileInputRef.current?.click()}
          disabled={parsing}
          aria-busy={parsing}
        >
          {parsing ? <Loader2 className="animate-spin" /> : <FileUp />}
          {parsing ? t("tele.parsing") : t("tele.upload")}
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.md,.markdown,.txt,application/pdf,text/markdown"
          className="hidden"
          onChange={(event) => void handleFile(event)}
          aria-label={t("tele.upload")}
        />
        <span className="text-muted-foreground ms-auto text-[11px]">
          {liveText.trim().length > 0 ? t("tele.following") : t("tele.manual")}
        </span>
      </div>

      <div className="px-4 pt-3">
        <div
          className="bg-secondary relative h-2 overflow-hidden rounded-full"
          role="progressbar"
          aria-label={t("tele.progressLabel")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(Math.min(1, elapsedSeconds / Math.max(1, totalSeconds)) * 100)}
        >
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-300",
              budget === "behind"
                ? "bg-gradient-to-r from-amber-400 to-rose-400"
                : "bg-gradient-to-r from-violet-500 via-indigo-500 to-cyan-400",
            )}
            style={{
              width: `${Math.min(1, elapsedSeconds / Math.max(1, totalSeconds)) * 100}%`,
            }}
          />
          {sections.map((section) => (
            <span
              key={section.id}
              aria-hidden="true"
              className="absolute inset-y-0 w-px bg-white/40 dark:bg-white/20"
              style={{ insetInlineStart: `${(section.startSeconds / Math.max(1, totalSeconds)) * 100}%` }}
            />
          ))}
        </div>
        <div className="text-muted-foreground mt-1.5 flex items-center justify-between text-[10px]">
          <span>{t("tele.elapsed", { time: formatClock(elapsedMs) })}</span>
          <span>
            {sections.length > 0
              ? t("tele.sectionProgress", { current: safeIndex + 1, total: sections.length })
              : t("tele.manual")}
          </span>
          <span>
            {currentSection
              ? t("tele.sectionBudget", {
                  used: formatClock(sectionRemaining * 1000),
                  budget: formatClock(currentSection.budgetSeconds * 1000),
                })
              : "—"}
          </span>
        </div>
      </div>

      {fileError || fileNote ? (
        <p
          role={fileError ? "alert" : "status"}
          className={cn(
            "mx-4 mt-2 rounded-lg border px-3 py-1.5 text-[11px]",
            fileError
              ? "border-destructive/30 bg-destructive/10 text-destructive"
              : "border-success/30 bg-success/10 text-success",
          )}
        >
          {fileError ?? fileNote}
        </p>
      ) : null}

      <div className="grid min-h-0 flex-1 gap-3 overflow-hidden p-4 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)_minmax(0,17rem)]">
        <label className="flex min-h-0 flex-col gap-1.5">
          <span className="text-muted-foreground text-[10px] font-semibold tracking-[0.14em] uppercase">
            {t("tele.script")}
          </span>
          <Textarea
            value={script}
            onChange={handleScriptChange}
            placeholder={t("tele.paste")}
            className="min-h-32 flex-1 resize-none font-mono text-[11px] leading-relaxed"
            spellCheck={false}
          />
        </label>

        <div
          ref={scrollRef}
          className="border-border/50 bg-background/30 relative min-h-40 overflow-y-auto rounded-xl border p-2.5"
          aria-live="polite"
        >
          {sections.length === 0 ? (
            <div className="text-muted-foreground flex h-full min-h-32 flex-col items-center justify-center gap-1 px-4 text-center">
              <BookOpenText className="size-6 opacity-40" aria-hidden="true" />
              <p className="text-sm font-medium">{t("tele.noScript")}</p>
              <p className="max-w-64 text-[11px] leading-snug">{t("tele.noScriptHint")}</p>
              <p className="text-muted-foreground/70 mt-1 text-[10px]">{t("tele.uploadHint")}</p>
            </div>
          ) : (
            <ol className="space-y-1.5">
              {sections.map((section, index) => {
                const isCurrent = index === safeIndex;
                const isPast = index < safeIndex;
                return (
                  <li key={section.id}>
                    <div
                      ref={(node) => {
                        if (node) sectionRefs.current.set(index, node);
                        else sectionRefs.current.delete(index);
                      }}
                      aria-current={isCurrent ? "step" : undefined}
                      className={cn(
                        "rounded-xl border px-3 py-2 transition-all duration-300",
                        isCurrent
                          ? "border-primary/45 bg-primary/10 ring-primary/25 shadow-[0_10px_30px_-18px_var(--color-primary)] ring-1"
                          : isPast
                            ? "border-transparent opacity-55"
                            : "border-transparent",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="flex min-w-0 items-center gap-1.5 text-[12px] font-semibold">
                          {isCurrent ? (
                            <ChevronRight className="text-primary size-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <Circle
                              className={cn("size-2.5 shrink-0", isPast ? "fill-success/60 text-success/60" : "text-muted-foreground/40")}
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">{section.title}</span>
                        </p>
                        <span className="text-muted-foreground shrink-0 font-mono text-[9px]">
                          {Math.round(section.budgetSeconds / 60)}m
                        </span>
                      </div>
                      <p
                        className={cn(
                          "mt-1 text-[11px] leading-relaxed",
                          isCurrent ? "text-foreground/90 line-clamp-none" : "text-muted-foreground line-clamp-2",
                        )}
                      >
                        {section.body}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <aside className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          <div className="glass rounded-xl border p-3">
            <p className="text-muted-foreground flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.12em] uppercase">
              <Clock3 className="size-3" aria-hidden="true" />
              {t("tele.currentSection")}
            </p>
            <p className="mt-1 text-[13px] font-semibold leading-snug">
              {currentSection?.title ?? t("tele.noScript")}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <div className="bg-secondary h-1.5 flex-1 overflow-hidden rounded-full">
                <div
                  className="bg-primary h-full rounded-full transition-[width]"
                  style={{
                    width: `${Math.min(
                      100,
                      (1 - sectionRemaining / Math.max(1, currentSection?.budgetSeconds ?? 1)) * 100,
                    )}%`,
                  }}
                />
              </div>
              <span
                className={cn(
                  "font-mono text-[10px] tabular-nums",
                  sectionRemaining < 10 && currentSection ? "text-warning" : "text-muted-foreground",
                )}
              >
                {formatClock(sectionRemaining * 1000)}
              </span>
            </div>
          </div>

          <div className="glass rounded-xl border p-3">
            <p className="text-muted-foreground flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.12em] uppercase">
              <Lightbulb className="size-3 text-amber-400" aria-hidden="true" />
              {t("tele.keyPoints")}
            </p>
            {coverage.length === 0 ? (
              <p className="text-muted-foreground mt-1.5 text-[10px] leading-snug">
                {t("tele.noKeyPoints")}
              </p>
            ) : (
              <ul className="mt-1.5 space-y-1.5">
                {coverage.map((point) => {
                  const covered = point.ratio >= 0.6;
                  return (
                    <li key={point.text} className="flex items-start gap-1.5">
                      <span
                        className={cn(
                          "mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full",
                          covered
                            ? "bg-success/20 text-success"
                            : "bg-warning/20 text-warning",
                        )}
                        aria-hidden="true"
                      >
                        {covered ? <Check className="size-2.5" /> : <Circle className="size-2" />}
                      </span>
                      <span
                        className={cn(
                          "text-[10px] leading-snug",
                          covered ? "text-muted-foreground line-through/0" : "text-foreground/85",
                        )}
                      >
                        {point.text}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {nextPoint && coverage.some((point) => point.ratio < 0.6) ? (
            <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2">
              <p className="flex items-start gap-1.5 text-[10px] leading-snug text-amber-700 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                {t("tele.reminder", { point: nextPoint.slice(0, 90) })}
              </p>
            </div>
          ) : null}
        </aside>
      </div>

      {budget === "behind" ? (
        <p
          className="text-warning border-border/50 flex items-center gap-1.5 border-t px-4 py-2 text-[11px]"
          aria-live="polite"
        >
          <AlertTriangle className="size-3.5" aria-hidden="true" />
          {t("tele.behindWarning")}
        </p>
      ) : null}
    </section>
  );
}
