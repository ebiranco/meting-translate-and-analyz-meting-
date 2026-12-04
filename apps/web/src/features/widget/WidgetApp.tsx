import { GripHorizontal, Lightbulb, Minus, Radio, Subtitles, X } from "lucide-react";
import { useEffect, useState } from "react";

import { useI18n } from "@/lib/i18n";
import { isTauri } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { EMPTY_SNAPSHOT, announceWidgetClosed, subscribeWidget, type WidgetSnapshot } from "@/lib/widget-bus";

const RTL_LANGUAGES = new Set(["fa", "ar", "he", "ur", "yi", "ps", "sd", "ug"]);

function isRtl(language: string): boolean {
  return RTL_LANGUAGES.has(language.toLowerCase().split("-")[0] ?? "");
}

function remainingLabel(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds)) return null;
  const clamped = Math.max(0, Math.round(seconds));
  return `${Math.floor(clamped / 60)}:${String(clamped % 60).padStart(2, "0")}`;
}

/** Always-on-top companion window rendered at `index.html?widget=1`. */
export function WidgetApp() {
  const { t, isRtl: uiRtl } = useI18n();
  const [snapshot, setSnapshot] = useState<WidgetSnapshot>(EMPTY_SNAPSHOT);

  useEffect(() => subscribeWidget(setSnapshot), []);

  useEffect(() => {
    document.body.classList.add("widget-root");
    return () => document.body.classList.remove("widget-root");
  }, []);

  const close = () => {
    announceWidgetClosed();
    if (isTauri()) {
      void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
        getCurrentWindow().close(),
      );
      return;
    }
    window.close();
  };

  const minimize = () => {
    if (!isTauri()) return;
    void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
      getCurrentWindow().minimize(),
    );
  };

  const primary = snapshot.translation || snapshot.liveText;
  const primaryRtl = isRtl(snapshot.targetLanguage);
  const nextPoint = snapshot.nextPoint ?? snapshot.keyPoints.find((point) => !point.covered)?.text;
  const remaining = remainingLabel(snapshot.sectionRemainingSeconds);

  return (
    <div
      dir={uiRtl ? "rtl" : "ltr"}
      className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-white/15 bg-[oklch(0.17_0.03_276/0.66)] text-white shadow-[0_24px_80px_-20px_rgba(0,0,0,0.75)] backdrop-blur-2xl"
    >
      <header
        data-tauri-drag-region
        className="widget-drag flex h-9 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-white/5 px-3"
      >
        <div data-tauri-drag-region className="flex min-w-0 items-center gap-2">
          <GripHorizontal className="size-3.5 text-white/40" aria-hidden="true" />
          <span className="truncate text-[11px] font-semibold tracking-wide text-white/85">
            {t("widget.title")}
          </span>
          {snapshot.recording ? (
            <span className="flex items-center gap-1 rounded-full bg-emerald-400/15 px-1.5 py-0.5 text-[9px] font-medium text-emerald-300">
              <span className="dot-pulse bg-emerald-400 inline-block size-1.5 rounded-full" />
              {t("live.recording")}
            </span>
          ) : (
            <Radio className="size-3 text-white/35" aria-hidden="true" />
          )}
        </div>
        <div className="no-drag flex items-center gap-0.5">
          <button
            type="button"
            onClick={minimize}
            aria-label="Minimize widget"
            className="grid size-6 place-items-center rounded-md text-white/50 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Minus className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={close}
            aria-label={t("action.close")}
            className="grid size-6 place-items-center rounded-md text-white/50 transition-colors hover:bg-rose-500/25 hover:text-rose-200"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[9px] font-semibold tracking-[0.14em] text-white/40 uppercase">
            <Subtitles className="size-3" aria-hidden="true" />
            {t("widget.subtitles")}
            <span className="text-white/25">·</span>
            <span className="font-mono tracking-normal normal-case">
              {snapshot.sourceLanguage} → {snapshot.targetLanguage}
            </span>
          </span>
          {remaining ? (
            <span className="rounded-full bg-white/10 px-1.5 py-0.5 font-mono text-[9px] text-white/60">
              {remaining}
            </span>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-hidden">
          <p
            dir={primaryRtl ? "rtl" : "ltr"}
            className={cn(
              "line-clamp-4 text-[17px] leading-snug font-medium tracking-tight text-white drop-shadow-sm",
              primaryRtl && "text-right font-[var(--font-fa)]",
            )}
            aria-live="polite"
          >
            {primary || <span className="text-white/35">{t("widget.noSpeech")}</span>}
          </p>
          {snapshot.translation && snapshot.liveText ? (
            <p
              dir={isRtl(snapshot.sourceLanguage) ? "rtl" : "ltr"}
              className="mt-1 line-clamp-2 text-[11px] leading-snug text-white/45"
            >
              {snapshot.liveText}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-1.5 border-t border-white/10 pt-2">
          <div className="flex items-center gap-1.5">
            <span className="grid size-4 shrink-0 place-items-center rounded bg-violet-400/20 text-violet-200">
              <span className="size-1.5 rounded-full bg-violet-300" />
            </span>
            <span className="truncate text-[10px] font-medium text-white/75">
              {snapshot.sectionTitle ?? t("widget.currentSection")}
            </span>
            {snapshot.sectionCount > 0 ? (
              <span className="ms-auto shrink-0 font-mono text-[9px] text-white/35">
                {snapshot.sectionIndex + 1}/{snapshot.sectionCount}
              </span>
            ) : null}
          </div>
          <div className="flex items-start gap-1.5 rounded-lg border border-amber-300/15 bg-amber-300/10 px-2 py-1.5">
            <Lightbulb className="mt-0.5 size-3 shrink-0 text-amber-300" aria-hidden="true" />
            <p className="line-clamp-2 text-[10px] leading-snug text-amber-100/90">
              {nextPoint ? (
                <>
                  <span className="font-semibold text-amber-200">{t("widget.nextPoint")}: </span>
                  {nextPoint}
                </>
              ) : (
                t("widget.noPoints")
              )}
            </p>
          </div>
        </div>
      </div>

      <footer
        data-tauri-drag-region
        className="widget-drag flex h-6 shrink-0 items-center justify-center border-t border-white/5 text-[8px] tracking-wide text-white/25"
      >
        {t("widget.drag")}
      </footer>
    </div>
  );
}
