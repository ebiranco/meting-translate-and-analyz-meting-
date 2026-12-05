import {
  Check,
  Circle,
  Clock3,
  GripHorizontal,
  Pause,
  Play,
  Radio,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  EMPTY_SNAPSHOT,
  sendWidgetCommand,
  subscribeWidget,
  type WidgetSnapshot,
} from "@/lib/widget-bus";
import {
  readWidgetPrefs,
  subscribeWidgetPrefs,
  type WidgetPrefs,
} from "@/lib/widget-prefs";

const RTL_LANGUAGES = new Set(["fa", "ar", "he", "ur", "ps", "sd", "ug"]);

function isRtl(language: string): boolean {
  return RTL_LANGUAGES.has(language.toLowerCase().split("-")[0] ?? "");
}

function remainingLabel(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "--:--";
  const clamped = Math.max(0, Math.round(seconds));
  return `${Math.floor(clamped / 60)}:${String(clamped % 60).padStart(2, "0")}`;
}

const FONT_SCALE: Record<
  WidgetPrefs["fontSize"],
  { primary: string; secondary: string; point: string }
> = {
  small: { primary: "text-lg", secondary: "text-[11px]", point: "text-[10px]" },
  medium: { primary: "text-2xl", secondary: "text-xs", point: "text-[11px]" },
  large: { primary: "text-[32px]", secondary: "text-sm", point: "text-xs" },
};

/**
 * Always-on-top presentation companion rendered at `index.html?widget=1`.
 *
 * A transparent, frameless window that sits above the call: live subtitles,
 * the current section, its countdown and the remaining key points, plus a
 * sticky transport bar. The window only receives snapshots and sends intents
 * over the widget bus — all teleprompter state stays in the main window.
 */
export function WidgetApp() {
  const { t, isRtl: uiRtl } = useI18n();
  const [snapshot, setSnapshot] = useState<WidgetSnapshot>(EMPTY_SNAPSHOT);
  const [prefs, setPrefs] = useState<WidgetPrefs>(readWidgetPrefs);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeWidget(setSnapshot), []);
  useEffect(() => subscribeWidgetPrefs(setPrefs), []);

  useEffect(() => {
    document.body.classList.add("widget-root");
    return () => document.body.classList.remove("widget-root");
  }, []);

  // Keep the caption pinned to the newest line while playback is running.
  useEffect(() => {
    if (!snapshot.running) return;
    const element = bodyRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [snapshot.running, snapshot.updatedAt]);

  const primary = snapshot.translation || snapshot.liveText;
  const primaryRtl = isRtl(snapshot.targetLanguage);
  const scale = FONT_SCALE[prefs.fontSize];
  const hasSections = snapshot.sectionCount > 0;
  const canPrev = hasSections && snapshot.sectionIndex > 0;
  const canNext = hasSections && snapshot.sectionIndex < snapshot.sectionCount - 1;
  const remaining = remainingLabel(snapshot.sectionRemainingSeconds);
  const urgent = (snapshot.sectionRemainingSeconds ?? Infinity) <= 10 && snapshot.running;

  return (
    <div dir={uiRtl ? "rtl" : "ltr"} className="h-screen w-screen overflow-hidden p-1.5">
      <div
        className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950/80 text-white shadow-[0_20px_60px_-24px_rgba(0,0,0,0.95)] ring-1 ring-white/10 backdrop-blur-xl"
        style={{ opacity: prefs.opacity / 100 }}
      >
        <header
          data-tauri-drag-region
          className="flex shrink-0 cursor-grab items-center gap-2 px-3 pt-2 pb-1.5"
        >
          <GripHorizontal className="size-4 shrink-0 text-white/30" aria-hidden="true" />
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[10px] font-semibold tracking-[0.14em] uppercase text-white/55">
              {t("widget.title")}
            </span>
            {snapshot.recording ? (
              <span className="flex items-center gap-1 rounded-full bg-emerald-400/20 px-1.5 py-0.5 text-[9px] font-medium text-emerald-300">
                <span className="dot-pulse inline-block size-1.5 rounded-full bg-emerald-400" />
                {t("live.recording")}
              </span>
            ) : (
              <Radio className="size-3 shrink-0 text-white/30" aria-hidden="true" />
            )}
          </div>
          <span
            dir="ltr"
            className="ms-auto shrink-0 font-mono text-[10px] tracking-wide text-white/45"
          >
            {snapshot.sourceLanguage} → {snapshot.targetLanguage}
          </span>
          {hasSections ? (
            <span
              dir="ltr"
              className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-white/70"
            >
              {t("widget.sectionOf", {
                current: snapshot.sectionIndex + 1,
                total: snapshot.sectionCount,
              })}
            </span>
          ) : null}
        </header>

        <div className="mx-3 h-px shrink-0 bg-white/10" />

        <div ref={bodyRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-1.5">
          <p
            dir={primaryRtl ? "rtl" : "ltr"}
            className={cn(
              "font-semibold leading-snug text-white drop-shadow",
              scale.primary,
              primaryRtl && "text-right font-[var(--font-fa)]",
            )}
            title={primary ?? ""}
          >
            {primary || <span className="text-white/30">{t("widget.noSpeech")}</span>}
          </p>
          {snapshot.translation && snapshot.liveText ? (
            <p
              dir={isRtl(snapshot.sourceLanguage) ? "rtl" : "ltr"}
              className={cn("leading-snug text-white/45", scale.secondary)}
              title={snapshot.liveText}
            >
              {snapshot.liveText}
            </p>
          ) : null}
          {snapshot.sectionTitle ? (
            <p className={cn("truncate font-medium text-white/65", scale.secondary)}>
              {snapshot.sectionTitle}
            </p>
          ) : null}

          {prefs.showKeyPoints ? (
            <div className="pt-1">
              <p className="text-[9px] font-semibold tracking-[0.16em] uppercase text-white/35">
                {t("widget.keyPoints")}
              </p>
              {snapshot.keyPoints.length === 0 ? (
                <p className="mt-0.5 text-[10px] leading-snug text-white/30">
                  {t("widget.noPoints")}
                </p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {snapshot.keyPoints.map((point, index) => (
                    <li key={`${index}-${point.text}`} className="flex items-start gap-1.5">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full",
                          point.covered
                            ? "bg-emerald-400/20 text-emerald-300"
                            : "bg-amber-400/20 text-amber-300",
                        )}
                      >
                        {point.covered ? (
                          <Check className="size-2.5" />
                        ) : (
                          <Circle className="size-2" />
                        )}
                      </span>
                      <span
                        className={cn(
                          "leading-snug",
                          scale.point,
                          point.covered ? "text-white/35 line-through" : "text-white/80",
                        )}
                      >
                        {point.text}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>

        {/* Sticky transport bar: large, unmistakable icons, minimal text. */}
        <footer
          role="group"
          aria-label={t("widget.controls")}
          className="mt-auto flex shrink-0 items-center gap-1.5 border-t border-white/10 bg-white/[0.06] px-2 py-1.5 backdrop-blur"
        >
          <button
            type="button"
            onClick={() => sendWidgetCommand({ type: "prev-section" })}
            disabled={!canPrev}
            aria-label={t("widget.prev")}
            title={t("widget.prev")}
            className="grid size-11 place-items-center rounded-xl text-white/75 transition hover:bg-white/10 hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-25"
          >
            <SkipBack className="size-6" fill="currentColor" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => sendWidgetCommand({ type: "toggle-play" })}
            disabled={!hasSections}
            aria-label={snapshot.running ? t("widget.pause") : t("widget.play")}
            aria-pressed={snapshot.running}
            title={snapshot.running ? t("widget.pause") : t("widget.play")}
            className="grid size-12 place-items-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-400 text-white shadow-[0_10px_24px_-10px_rgba(139,92,246,0.95)] ring-1 ring-white/30 transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30"
          >
            {snapshot.running ? (
              <Pause className="size-5" fill="currentColor" aria-hidden="true" />
            ) : (
              <Play className="size-5 ms-0.5" fill="currentColor" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => sendWidgetCommand({ type: "next-section" })}
            disabled={!canNext}
            aria-label={t("widget.next")}
            title={t("widget.next")}
            className="grid size-11 place-items-center rounded-xl text-white/75 transition hover:bg-white/10 hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-25"
          >
            <SkipForward className="size-6" fill="currentColor" aria-hidden="true" />
          </button>

          {!hasSections ? (
            <span className="min-w-0 flex-1 truncate ps-1 text-[10px] leading-snug text-white/35">
              {t("widget.noSections")}
            </span>
          ) : null}

          {prefs.showBudget ? (
            <div
              className={cn(
                "ms-auto flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1",
                urgent ? "bg-rose-500/20 text-rose-200" : "bg-white/10 text-white",
              )}
              title={t("widget.timeLeft")}
            >
              <Clock3
                className={cn("size-4", urgent ? "text-rose-200" : "text-white/50")}
                aria-hidden="true"
              />
              <span className="font-mono text-lg leading-none tabular-nums" dir="ltr">
                {remaining}
              </span>
            </div>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
