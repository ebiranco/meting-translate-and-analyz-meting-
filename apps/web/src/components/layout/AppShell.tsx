import { AudioWaveform, Cpu, Settings2, Sparkles } from "lucide-react";
import type * as React from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/layout/StatusPill";
import type { HealthState } from "@/hooks/use-health";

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
  onOpenOrchestrator,
  children,
}: {
  health: HealthState;
  onOpenOrchestrator: () => void;
  children: React.ReactNode;
}) {
  const status = healthTone(health);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-border/70 bg-background/80 z-20 flex h-14 shrink-0 items-center justify-between border-b px-5 backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="bg-primary/15 text-primary ring-primary/25 grid size-9 place-items-center rounded-lg ring-1">
            <AudioWaveform className="size-4.5" aria-hidden="true" />
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tracking-tight">VoxLink</span>
              <Badge variant="outline" className="hidden px-1.5 py-0 text-[10px] sm:inline-flex">
                Phase 3
              </Badge>
            </div>
            <p className="text-muted-foreground text-[11px]">
              Local-first speech translation for meetings
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
          <Badge variant="secondary" className="hidden gap-1 md:inline-flex">
            <Cpu className="size-3" aria-hidden="true" />
            CPU · int8
          </Badge>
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
            title="Settings panel is on the right"
            onClick={() => document.getElementById("settings-panel")?.focus()}
          >
            <Settings2 />
          </Button>
        </div>
      </header>

      <main className="app-glow flex min-h-0 flex-1 overflow-hidden">{children}</main>
    </div>
  );
}
