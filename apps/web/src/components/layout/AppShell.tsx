import {
  AudioWaveform,
  Captions,
  Cpu,
  FileText,
  Globe2,
  Languages,
  Moon,
  PictureInPicture2,
  ScrollText,
  Settings2,
  Sparkles,
  Stethoscope,
  Sun,
  Volume2,
} from "lucide-react";
import { useState, useEffect, type ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/layout/StatusPill";
import type { HealthState } from "@/hooks/use-health";
import { DEFAULT_MODES } from "@/hooks/use-service-modes";
import type { Theme } from "@/hooks/use-theme";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { setWidgetWindow } from "@/lib/tauri";
import { onWidgetClosed } from "@/lib/widget-bus";
import { cn } from "@/lib/utils";
import type { ServiceMode, ServiceModes } from "@app/shared";

export type AppView = "live" | "teleprompter" | "report" | "diagnostics";

const VIEWS: Array<{ key: AppView; label: MessageKey; icon: typeof Captions }> = [
  { key: "live", label: "nav.live", icon: Captions },
  { key: "teleprompter", label: "nav.teleprompter", icon: ScrollText },
  { key: "report", label: "nav.report", icon: FileText },
  { key: "diagnostics", label: "nav.diagnostics", icon: Stethoscope },
];

function healthTone(state: HealthState): {
  tone: "pending" | "error" | "warn" | "ok";
  labelKey: MessageKey;
} {
  if (state.status === "loading") return { tone: "pending", labelKey: "status.checking" };
  if (state.status === "error") return { tone: "error", labelKey: "status.offline" };
  if (state.data?.status === "degraded") return { tone: "warn", labelKey: "status.degraded" };
  return { tone: "ok", labelKey: "status.online" };
}

function ModeChip({
  icon: Icon,
  label,
  mode,
}: {
  icon: typeof Cpu;
  label: string;
  mode: ServiceMode;
}) {
  const cloud = mode === "cloud";
  return (
    <span
      title={`${label}: ${cloud ? "cloud" : "local"}`}
      className={cn(
        "hidden items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs font-medium tracking-wide uppercase transition-colors lg:inline-flex",
        cloud
          ? "border-sky-400/25 bg-sky-400/10 text-sky-500 dark:text-sky-300"
          : "border-emerald-400/25 bg-emerald-400/10 text-emerald-600 dark:text-emerald-300",
      )}
    >
      <Icon className="size-2.5" aria-hidden="true" />
      {label}
    </span>
  );
}

export function AppShell({
  health,
  view,
  onViewChange,
  theme,
  onToggleTheme,
  onOpenOrchestrator,
  onOpenSettings,
  modes = DEFAULT_MODES,
  children,
}: {
  health: HealthState;
  view: AppView;
  onViewChange: (view: AppView) => void;
  theme: Theme;
  onToggleTheme: () => void;
  onOpenOrchestrator: () => void;
  onOpenSettings?: () => void;
  modes?: ServiceModes;
  children: ReactNode;
}) {
  const { t, locale, toggleLocale } = useI18n();
  const status = healthTone(health);
  const [widgetOpen, setWidgetOpen] = useState(false);
  const [widgetHint, setWidgetHint] = useState<string | null>(null);

  useEffect(() => onWidgetClosed(() => setWidgetOpen(false)), []);

  const toggleWidget = async () => {
    const next = !widgetOpen;
    try {
      const native = await setWidgetWindow(next);
      setWidgetOpen(next);
      if (!native && next) {
        setWidgetHint(t("widget.browserFallback"));
        window.setTimeout(() => setWidgetHint(null), 6000);
      }
    } catch {
      setWidgetHint(t("widget.browserFallback"));
      window.setTimeout(() => setWidgetHint(null), 6000);
    }
  };

  return (
    <div className="relative flex h-screen min-h-0 flex-col overflow-hidden">
      <header className="glass-strong sheen-top sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b px-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-violet-500/90 via-indigo-500/80 to-cyan-400/80 text-white shadow-[0_10px_24px_-10px_rgba(99,102,241,0.85),inset_0_1px_0_rgba(255,255,255,0.55)] ring-1 ring-white/25">
            <AudioWaveform className="size-5 drop-shadow" aria-hidden="true" />
            <span className="absolute inset-x-1.5 bottom-1 h-px rounded-full bg-white/40" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-2">
              <span className="aurora-text text-[15px] font-semibold tracking-tight">
                {t("app.name")}
              </span>
              <Badge variant="outline" className="hidden px-1.5 py-0 text-xs sm:inline-flex">
                <Cpu className="size-2.5" aria-hidden="true" />
                {t("app.cpuLocal")}
              </Badge>
            </div>
            <p className="text-muted-foreground hidden truncate text-sm sm:block">
              {t("app.tagline")}
            </p>
          </div>
        </div>

        <nav
          aria-label={t("nav.workspace")}
          className="glass-panel hidden items-center gap-1 rounded-xl border p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] md:flex"
        >
          {VIEWS.map((item) => {
            const Icon = item.icon;
            const active = view === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onViewChange(item.key)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-all duration-300",
                  active
                    ? "bg-gradient-to-b from-white/85 to-white/60 text-slate-900 shadow-[0_2px_8px_-2px_rgba(15,23,42,0.35),inset_0_1px_0_white] dark:from-white/16 dark:to-white/5 dark:text-white dark:shadow-[0_2px_10px_-2px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.18)]"
                    : "text-muted-foreground hover:text-foreground hover:bg-white/40 dark:hover:bg-white/5",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {t(item.label)}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5">
          <div className="hidden items-center gap-1 xl:flex">
            <ModeChip icon={AudioWaveform} label="STT" mode={modes.stt} />
            <ModeChip icon={Languages} label="MT" mode={modes.translation} />
            <ModeChip icon={Volume2} label="TTS" mode={modes.tts} />
            <ModeChip icon={Sparkles} label="Clone" mode={modes.cloning} />
          </div>
          <StatusPill
            tone={status.tone}
            label={t(status.labelKey)}
            detail={
              health.error
                ? health.error
                : health.data
                  ? `${health.data.service} v${health.data.version}`
                  : undefined
            }
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleLocale}
            aria-label={t("a11y.language")}
            title={locale === "fa" ? "English" : "فارسی"}
            className="gap-1.5 px-2 font-semibold"
          >
            <Globe2 className="size-4" aria-hidden="true" />
            <span className="text-sm tracking-wider">{locale === "fa" ? "FA" : "EN"}</span>
          </Button>
          <Button
            onClick={() => void toggleWidget()}
            aria-label={t("a11y.widget")}
            aria-pressed={widgetOpen}
            title={widgetOpen ? t("widget.disable") : t("widget.enable")}
            size="sm"
            className={cn(
              "relative h-9 gap-2 overflow-hidden rounded-xl px-3 text-sm font-semibold text-white",
              "bg-gradient-to-br from-fuchsia-500 via-violet-500 to-cyan-400",
              "shadow-[0_10px_26px_-10px_rgba(168,85,247,0.95)] ring-1 ring-white/35",
              "transition-transform duration-200 hover:scale-[1.03] hover:brightness-110 active:scale-95",
              "hover:bg-gradient-to-br",
              widgetOpen && "ring-2 ring-white/80 brightness-110",
            )}
          >
            <PictureInPicture2 className="size-4 shrink-0" aria-hidden="true" />
            <span className="hidden whitespace-nowrap sm:inline">{t("widget.open")}</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("a11y.theme")}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            onClick={onToggleTheme}
          >
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("a11y.orchestrator")}
            title="Orchestrator dashboard"
            onClick={onOpenOrchestrator}
            className="hidden sm:inline-flex"
          >
            <Sparkles />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("a11y.settings")}
            title="Settings panel"
            onClick={() => {
              const panel = document.getElementById("settings-panel");
              panel?.focus();
              if (panel && window.getComputedStyle(panel).position === "fixed") onOpenSettings?.();
            }}
          >
            <Settings2 />
          </Button>
        </div>
      </header>

      <nav
        aria-label={t("nav.workspace")}
        className="glass border-border/50 flex items-center gap-1 border-b px-3 py-1.5 md:hidden"
      >
        {VIEWS.map((item) => {
          const Icon = item.icon;
          const active = view === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onViewChange(item.key)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium transition-colors",
                active
                  ? "bg-primary/12 text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {t(item.label)}
            </button>
          );
        })}
      </nav>

      <main className="app-glow flex h-0 min-h-0 flex-1 overflow-hidden">{children}</main>

      {widgetHint ? (
        <div
          role="status"
          className="glass-strong enter-up fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full border px-4 py-2 text-[11px] shadow-lg"
        >
          {widgetHint}
        </div>
      ) : null}
    </div>
  );
}
