import {
  AudioWaveform,
  Captions,
  Cpu,
  FileText,
  Moon,
  ScrollText,
  Settings2,
  Sparkles,
  Stethoscope,
  Sun,
} from "lucide-react";
import type * as React from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/layout/StatusPill";
import type { HealthState } from "@/hooks/use-health";
import type { Theme } from "@/hooks/use-theme";
import { cn } from "@/lib/utils";

export type AppView = "live" | "teleprompter" | "report" | "diagnostics";

const VIEWS: Array<{ key: AppView; label: string; icon: typeof Captions }> = [
  { key: "live", label: "Live", icon: Captions },
  { key: "teleprompter", label: "Teleprompter", icon: ScrollText },
  { key: "report", label: "Report", icon: FileText },
  { key: "diagnostics", label: "Diagnostics", icon: Stethoscope },
];

function healthTone(state: HealthState) {
  if (state.status === "loading") {
    return { tone: "pending" as const, label: "Checking API" };
  }
  if (state.status === "error") {
    return { tone: "error" as const, label: "API offline" };
  }
  if (state.data?.status === "degraded") {
    return { tone: "warn" as const, label: "Degraded" };
  }
  return { tone: "ok" as const, label: "API online" };
}

export function AppShell({
  health,
  view,
  onViewChange,
  theme,
  onToggleTheme,
  onOpenOrchestrator,
  children,
}: {
  health: HealthState;
  view: AppView;
  onViewChange: (view: AppView) => void;
  theme: Theme;
  onToggleTheme: () => void;
  onOpenOrchestrator: () => void;
  children: React.ReactNode;
}) {
  const status = healthTone(health);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="glass-strong z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="bg-primary/15 text-primary ring-primary/25 grid size-9 shrink-0 place-items-center rounded-lg ring-1">
            <AudioWaveform className="size-4.5" aria-hidden="true" />
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tracking-tight">VoxLink</span>
              <Badge variant="outline" className="hidden px-1.5 py-0 text-[10px] sm:inline-flex">
                CPU · local
              </Badge>
            </div>
            <p className="text-muted-foreground hidden text-[11px] sm:block">
              Local-first speech translation for meetings
            </p>
          </div>
        </div>

        <nav
          aria-label="Workspace views"
          className="bg-muted/40 border-border/60 hidden items-center gap-0.5 rounded-lg border p-0.5 md:flex"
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
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors",
                  active
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5">
          <StatusPill
            tone={status.tone}
            label={status.label}
            detail={
              health.error
                ? health.error
                : health.data
                  ? `${health.data.service} v${health.data.version}`
                  : undefined
            }
          />
          <Badge variant="secondary" className="hidden gap-1 lg:inline-flex">
            <Cpu className="size-3" aria-hidden="true" />
            int8
          </Badge>
          <Button
            variant="ghost"
            size="icon"
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            onClick={onToggleTheme}
          >
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open orchestrator dashboard"
            title="Orchestrator dashboard"
            onClick={onOpenOrchestrator}
          >
            <Sparkles />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Focus settings panel"
            title="Settings panel"
            onClick={() => document.getElementById("settings-panel")?.focus()}
          >
            <Settings2 />
          </Button>
        </div>
      </header>

      <nav
        aria-label="Workspace views"
        className="border-border/60 bg-background/60 flex items-center gap-1 border-b px-3 py-1.5 md:hidden"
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
                "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium",
                active ? "bg-primary/12 text-primary" : "text-muted-foreground",
              )}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </nav>

      <main className="app-glow flex min-h-0 flex-1 overflow-hidden">{children}</main>
    </div>
  );
}
