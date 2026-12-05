import {
  Check,
  Circle,
  Maximize2,
  Minus,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sun,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/lib/i18n";
import { isTauri } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import {
  EMPTY_SNAPSHOT,
  sendWidgetCommand,
  subscribeWidget,
  type WidgetSnapshot,
} from "@/lib/widget-bus";
import {
  publishWidgetPrefs,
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
  small: { primary: "text-xl", secondary: "text-[11px]", point: "text-[10px]" },
  medium: { primary: "text-2xl", secondary: "text-xs", point: "text-[11px]" },
  large: { primary: "text-[34px]", secondary: "text-sm", point: "text-xs" },
};

/** Window heights used when the companion collapses or expands (Tauri only). */
const EXPANDED_HEIGHT = 380;
const COLLAPSED_HEIGHT = 78;

const GLASS =
  "border border-slate-900/10 bg-white/60 text-slate-900 ring-1 ring-white/50 " +
  "dark:border-white/15 dark:bg-black/45 dark:text-white dark:ring-white/10 " +
  "backdrop-blur-2xl backdrop-saturate-150";

const GLOW =
  "shadow-[0_0_48px_-16px_rgba(139,92,246,0.6),0_26px_70px_-34px_rgba(0,0,0,0.95)]";

/**
 * Circular countdown for the current section.
 *
 * The ring drains as the section budget is consumed and turns rose in the last
 * ten seconds, so the remaining time reads at a glance without a text label.
 */
function TimerRing({
  remainingSeconds,
  budgetSeconds,
  urgent,
  label,
}: {
  remainingSeconds: number | null;
  budgetSeconds: number | null;
  urgent: boolean;
  label: string;
}) {
  const progress =
    budgetSeconds && budgetSeconds > 0 && remainingSeconds !== null
      ? Math.max(0, Math.min(1, remainingSeconds / budgetSeconds))
      : 0;
  const radius = 16;
  const circumference = 2 * Math.PI * radius;

  return (
    <div
      role="timer"
      aria-label={`${label} ${remainingLabel(remainingSeconds)}`}
      title={label}
      className="relative grid size-12 shrink-0 place-items-center"
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          strokeWidth="3"
          className="stroke-slate-900/10 dark:stroke-white/10"
        />
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress)}
          className={cn(
            "transition-[stroke-dashoffset] duration-500 ease-linear",
            urgent ? "stroke-rose-400" : "stroke-cyan-400",
          )}
        />
      </svg>
      <span className="font-mono text-[11px] font-semibold tabular-nums" dir="ltr">
        {remainingLabel(remainingSeconds)}
      </span>
    </div>
  );
}

/**
 * Always-on-top presentation companion rendered at `index.html?widget=1`.
 *
 * A transparent, frameless glass card that floats above the call. The window
 * itself is painted none (`html[data-surface="widget"]`), so only the card is
 * visible; in the Tauri build the corners and the gap around it are truly
 * transparent. Snapshots arrive over the widget bus and transport intents go
 * back to the main window — no teleprompter state lives here.
 */
export function WidgetApp() {
  const { t, isRtl: uiRtl } = useI18n();
  const [snapshot, setSnapshot] = useState<WidgetSnapshot>(EMPTY_SNAPSHOT);
  const [prefs, setPrefs] = useState<WidgetPrefs>(readWidgetPrefs);
  const [collapsed, setCollapsed] = useState(false);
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

  // The native window shrinks to the collapsed bar so it never blocks the call
  // with invisible clickable area. Browsers keep the popup size.
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void (async () => {
      try {
        const { getCurrentWindow, LogicalSize } = await import("@tauri-apps/api/window");
        if (!active) return;
        await getCurrentWindow().setSize(
          new LogicalSize(720, collapsed ? COLLAPSED_HEIGHT : EXPANDED_HEIGHT),
        );
      } catch {
        /* missing permission or a browser preview */
      }
    })();
    return () => {
      active = false;
    };
  }, [collapsed]);

  const primary = snapshot.translation || snapshot.liveText;
  const primaryRtl = isRtl(snapshot.targetLanguage);
  const scale = FONT_SCALE[prefs.fontSize];
  const hasSections = snapshot.sectionCount > 0;
  const canPrev = hasSections && snapshot.sectionIndex > 0;
  const canNext = hasSections && snapshot.sectionIndex < snapshot.sectionCount - 1;
  const urgent = (snapshot.sectionRemainingSeconds ?? Infinity) <= 10 && snapshot.running;
  const playing = snapshot.running;

  const playButton = (size: string, icon: string) => (
    <button
      type="button"
      onClick={() => sendWidgetCommand({ type: "toggle-play" })}
      disabled={!hasSections}
      aria-label={playing ? t("widget.pause") : t("widget.play")}
      aria-pressed={playing}
      title={playing ? t("widget.pause") : t("widget.play")}
      className={cn(
        "grid place-items-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-400 text-white",
        "shadow-[0_10px_26px_-10px_rgba(139,92,246,0.95)] ring-1 ring-white/40",
        "transition duration-200 hover:scale-105 hover:brightness-110 active:scale-95",
        "disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:scale-100",
        size,
      )}
    >
      {playing ? (
        <Pause className={icon} fill="currentColor" aria-hidden="true" />
      ) : (
        <Play className={cn(icon, "ms-0.5")} fill="currentColor" aria-hidden="true" />
      )}
    </button>
  );

  if (collapsed) {
    return (
      <div dir={uiRtl ? "rtl" : "ltr"} className="flex h-screen w-screen items-center justify-center bg-transparent p-1.5">
        <div
          data-widget-card
          data-tauri-drag-region
          className={cn(
            "flex h-12 w-full max-w-sm items-center gap-2 rounded-full px-2",
            GLASS,
            GLOW,
          )}
          style={{ opacity: prefs.opacity / 100 }}
        >
          {playButton("size-9", "size-4")}
          <span className="font-mono text-sm font-semibold tabular-nums" dir="ltr">
            {remainingLabel(snapshot.sectionRemainingSeconds)}
          </span>
          {hasSections ? (
            <span className="font-mono text-[11px] text-slate-500 dark:text-white/45" dir="ltr">
              {t("widget.sectionOf", {
                current: snapshot.sectionIndex + 1,
                total: snapshot.sectionCount,
              })}
            </span>
          ) : null}
          <span className="flex-1" />
          <span
            aria-hidden="true"
            className="h-1 w-8 rounded-full bg-slate-900/15 dark:bg-white/20"
          />
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            aria-label={t("widget.expand")}
            title={t("widget.expand")}
            className="grid size-8 place-items-center rounded-full text-slate-500 transition hover:scale-110 hover:bg-slate-900/5 hover:text-slate-700 dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <Maximize2 className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div dir={uiRtl ? "rtl" : "ltr"} className="h-screen w-screen overflow-hidden bg-transparent p-1.5">
      <div
        data-widget-card
        className={cn(
          "group relative flex h-full flex-col overflow-hidden rounded-[26px]",
          GLASS,
          GLOW,
        )}
        style={{ opacity: prefs.opacity / 100 }}
      >
        {/* Minimal drag handle; labels only appear on hover. */}
        <header
          data-tauri-drag-region
          className="relative flex h-9 shrink-0 cursor-grab items-center justify-center px-3 pt-1"
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-12 rounded-full bg-slate-900/15 transition-colors duration-300 group-hover:bg-slate-900/25 dark:bg-white/20 dark:group-hover:bg-white/30"
          />
          <div className="pointer-events-none absolute inset-y-0 start-3 flex items-center gap-2 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-within:opacity-100">
            <span className="text-[9px] font-semibold tracking-[0.18em] uppercase text-slate-500/80 dark:text-white/50">
              {t("widget.title")}
            </span>
            <span dir="ltr" className="font-mono text-[9px] text-slate-400 dark:text-white/30">
              {snapshot.sourceLanguage} → {snapshot.targetLanguage}
            </span>
            {hasSections ? (
              <span
                dir="ltr"
                className="rounded-full bg-slate-900/5 px-1.5 py-0.5 font-mono text-[9px] text-slate-500 dark:bg-white/10 dark:text-white/55"
              >
                {t("widget.sectionOf", {
                  current: snapshot.sectionIndex + 1,
                  total: snapshot.sectionCount,
                })}
              </span>
            ) : null}
          </div>
          <div className="absolute inset-y-0 end-2 flex items-center gap-1">
            {snapshot.recording ? (
              <span
                title={t("live.recording")}
                className="dot-pulse size-1.5 rounded-full bg-emerald-400"
              />
            ) : null}
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label={t("widget.collapse")}
              title={t("widget.collapse")}
              className="grid size-7 place-items-center rounded-full text-slate-500 opacity-50 transition hover:bg-slate-900/5 hover:text-slate-700 hover:opacity-100 focus-visible:opacity-100 dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <Minus className="size-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Centered, large caption. */}
        <div
          ref={bodyRef}
          className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 overflow-y-auto px-6 pb-1 text-center"
        >
          <p
            dir={primaryRtl ? "rtl" : "ltr"}
            className={cn(
              "w-full text-balance font-semibold leading-snug tracking-tight",
              "[text-shadow:0_1px_2px_rgba(0,0,0,0.25)] dark:[text-shadow:0_1px_10px_rgba(0,0,0,0.55)]",
              scale.primary,
              primaryRtl && "font-[var(--font-fa)]",
            )}
            title={primary ?? ""}
          >
            {primary || (
              <span className="text-slate-400/70 dark:text-white/30">{t("widget.noSpeech")}</span>
            )}
          </p>

          {snapshot.translation && snapshot.liveText ? (
            <p
              dir={isRtl(snapshot.sourceLanguage) ? "rtl" : "ltr"}
              className={cn(
                "w-full truncate text-slate-500/90 dark:text-white/40",
                scale.secondary,
              )}
              title={snapshot.liveText}
            >
              {snapshot.liveText}
            </p>
          ) : null}

          {snapshot.sectionTitle ? (
            <p
              className={cn(
                "w-full truncate font-medium text-slate-500 dark:text-white/45",
                scale.secondary,
              )}
            >
              {snapshot.sectionTitle}
            </p>
          ) : null}

          {prefs.showKeyPoints && snapshot.keyPoints.length > 0 ? (
            <ul className="mt-1 w-full max-w-md space-y-1 text-start">
              {snapshot.keyPoints.slice(0, 3).map((point, index) => (
                <li key={`${index}-${point.text}`} className="flex items-start gap-1.5">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full",
                      point.covered
                        ? "bg-emerald-400/20 text-emerald-500 dark:text-emerald-300"
                        : "bg-amber-400/20 text-amber-600 dark:text-amber-300",
                    )}
                  >
                    {point.covered ? <Check className="size-2.5" /> : <Circle className="size-2" />}
                  </span>
                  <span
                    className={cn(
                      "leading-snug",
                      scale.point,
                      point.covered
                        ? "text-slate-400 line-through dark:text-white/30"
                        : "text-slate-600 dark:text-white/75",
                    )}
                  >
                    {point.text}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {!hasSections ? (
            <p className="text-[10px] leading-snug text-slate-400 dark:text-white/30">
              {t("widget.noSections")}
            </p>
          ) : null}
        </div>

        {/* Glass transport bar. */}
        <footer className="shrink-0 px-2.5 pt-1 pb-2.5">
          <div
            role="group"
            aria-label={t("widget.controls")}
            className="flex items-center justify-between gap-2 rounded-2xl border border-slate-900/10 bg-white/40 px-1.5 py-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] backdrop-blur-md dark:border-white/10 dark:bg-white/[0.06] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
          >
            {/* Quick opacity: the slider pops up above the sun icon on hover. */}
            <div className="group/opacity relative">
              <button
                type="button"
                aria-label={t("settings.widget.opacity")}
                title={t("settings.widget.opacity")}
                className="grid size-9 place-items-center rounded-full text-slate-500 transition hover:bg-slate-900/5 hover:text-slate-700 dark:text-white/50 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <Sun className="size-4" aria-hidden="true" />
              </button>
              <div className="pointer-events-none invisible absolute bottom-full start-0 z-10 mb-2 flex w-44 items-center gap-2 rounded-full border border-slate-900/10 bg-white/70 px-3 py-2 opacity-0 shadow-lg backdrop-blur-xl transition-opacity duration-200 group-focus-within/opacity:pointer-events-auto group-focus-within/opacity:visible group-focus-within/opacity:opacity-100 group-hover/opacity:pointer-events-auto group-hover/opacity:visible group-hover/opacity:opacity-100 dark:border-white/15 dark:bg-black/60">
                <Sun className="size-3.5 shrink-0 text-slate-400 dark:text-white/40" aria-hidden="true" />
                <input
                  type="range"
                  min={50}
                  max={100}
                  step={5}
                  value={prefs.opacity}
                  onChange={(event) =>
                    setPrefs(publishWidgetPrefs({ opacity: Number(event.target.value) }))
                  }
                  aria-label={t("settings.widget.opacity")}
                  className="h-1 w-full accent-cyan-400"
                />
                <span className="w-8 shrink-0 text-end font-mono text-[10px] tabular-nums text-slate-500 dark:text-white/50">
                  {prefs.opacity}%
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => sendWidgetCommand({ type: "prev-section" })}
                disabled={!canPrev}
                aria-label={t("widget.prev")}
                title={t("widget.prev")}
                className="grid size-10 place-items-center rounded-full text-slate-600 transition duration-200 hover:scale-110 hover:bg-slate-900/5 hover:text-slate-900 active:scale-95 disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:scale-100 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <SkipBack className="size-5" fill="currentColor" aria-hidden="true" />
              </button>

              {playButton("size-12", "size-5")}

              <button
                type="button"
                onClick={() => sendWidgetCommand({ type: "next-section" })}
                disabled={!canNext}
                aria-label={t("widget.next")}
                title={t("widget.next")}
                className="grid size-10 place-items-center rounded-full text-slate-600 transition duration-200 hover:scale-110 hover:bg-slate-900/5 hover:text-slate-900 active:scale-95 disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:scale-100 dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <SkipForward className="size-5" fill="currentColor" aria-hidden="true" />
              </button>
            </div>

            {prefs.showBudget ? (
              <TimerRing
                remainingSeconds={snapshot.sectionRemainingSeconds}
                budgetSeconds={snapshot.sectionBudgetSeconds}
                urgent={urgent}
                label={t("widget.timeLeft")}
              />
            ) : (
              <div className="size-12 shrink-0" aria-hidden="true" />
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
