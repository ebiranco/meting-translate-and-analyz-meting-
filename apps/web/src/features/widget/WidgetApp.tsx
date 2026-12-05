import { GripHorizontal, Radio } from "lucide-react";
import { useEffect, useState } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { EMPTY_SNAPSHOT, subscribeWidget, type WidgetSnapshot } from "@/lib/widget-bus";

const RTL_LANGUAGES = new Set(["fa", "ar", "he", "ur", "ps", "sd", "ug"]);

function isRtl(language: string): boolean {
  return RTL_LANGUAGES.has(language.toLowerCase().split("-")[0] ?? "");
}

function remainingLabel(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds)) return null;
  const clamped = Math.max(0, Math.round(seconds));
  return `${Math.floor(clamped / 60)}:${String(clamped % 60).padStart(2, "0")}`;
}

/**
 * Always-on-top companion window rendered at `index.html?widget=1`.
 *
 * A slim, transparent, frameless top-center banner that stays above the call.
 * The whole bar is a drag region so the window can be repositioned.
 */
export function WidgetApp() {
  const { t, isRtl: uiRtl } = useI18n();
  const [snapshot, setSnapshot] = useState<WidgetSnapshot>(EMPTY_SNAPSHOT);

  useEffect(() => subscribeWidget(setSnapshot), []);

  useEffect(() => {
    document.body.classList.add("widget-root");
    return () => document.body.classList.remove("widget-root");
  }, []);

  const primary = snapshot.translation || snapshot.liveText;
  const primaryRtl = isRtl(snapshot.targetLanguage);
  const remaining = remainingLabel(snapshot.sectionRemainingSeconds);

  return (
    <div
      dir={uiRtl ? "rtl" : "ltr"}
      data-tauri-drag-region
      className={cn(
        "fixed top-0 left-1/2 -translate-x-1/2 z-50 w-full max-w-2xl shrink-0 flex h-12 items-center justify-between overflow-hidden gap-2 px-3",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <GripHorizontal className="size-3.5 text-white/40 shrink-0" aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[10px] font-semibold tracking-wide text-white/70">
            {t("widget.title")}
          </span>
          <span className="flex items-center gap-1 text-[9px] text-white/50 font-mono leading-none">
            {snapshot.sourceLanguage} → {snapshot.targetLanguage}
          </span>
        </div>
        {snapshot.recording ? (
          <span className="flex items-center gap-1 rounded-full bg-emerald-400/20 px-1.5 py-0.5 text-[9px] font-medium text-emerald-300">
            <span className="dot-pulse bg-emerald-400 inline-block size-1.5 rounded-full" />
            {t("live.recording")}
          </span>
        ) : (
          <Radio className="size-3 text-white/35 shrink-0" aria-hidden="true" />
        )}
      </div>

      <div className="min-w-0 flex-1 overflow-hidden">
        <p
          dir={primaryRtl ? "rtl" : "ltr"}
          className={cn(
            "truncate text-[16px] leading-snug font-medium text-white drop-shadow-md",
            primaryRtl && "text-right font-[var(--font-fa)]",
          )}
          title={primary ?? ""}
        >
          {primary || <span className="text-white/35">{t("widget.noSpeech")}</span>}
        </p>
        {snapshot.translation && snapshot.liveText ? (
          <p
            dir={isRtl(snapshot.sourceLanguage) ? "rtl" : "ltr"}
            className="truncate text-[11px] leading-snug text-white/45"
            title={snapshot.liveText}
          >
            {snapshot.liveText}
          </p>
        ) : snapshot.sectionTitle || snapshot.nextPoint ? (
          <p className="truncate text-[11px] leading-snug text-white/40">
            {snapshot.sectionTitle ?? snapshot.nextPoint}
          </p>
        ) : null}
      </div>

      {remaining ? (
        <span className="shrink-0 rounded-full bg-white/10 px-1.5 py-0.5 font-mono text-[9px] text-white/60">
          {remaining} {t("widget.seconds")}
        </span>
      ) : null}
    </div>
  );
}
