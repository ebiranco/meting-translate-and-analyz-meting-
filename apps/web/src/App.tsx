import { useState } from "react";

import { AppShell, type AppView } from "@/components/layout/AppShell";
import { DiagnosticsPanel } from "@/features/diagnostics/DiagnosticsPanel";
import { OrchestratorPanel } from "@/features/orchestrator/OrchestratorPanel";
import { ReportPanel } from "@/features/reports/ReportPanel";
import { SettingsPane } from "@/features/settings/SettingsPane";
import { Teleprompter } from "@/features/teleprompter/Teleprompter";
import { TranslationPane } from "@/features/translation/TranslationPane";
import { useHealth } from "@/hooks/use-health";
import { LiveSessionProvider, useLiveSession } from "@/hooks/use-live-session";
import { useTheme } from "@/hooks/use-theme";

function Workspace({
  view,
  onOpenReport,
}: {
  view: AppView;
  onOpenReport: () => void;
}) {
  if (view === "teleprompter") {
    return <TeleprompterView />;
  }
  if (view === "report") {
    return <ReportPanel />;
  }
  if (view === "diagnostics") {
    return <DiagnosticsPanel />;
  }
  return <TranslationPane onOpenReport={onOpenReport} />;
}

function TeleprompterView() {
  const { liveText } = useLiveSession();
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col p-4">
      <div className="mb-3">
        <h1 className="text-base font-semibold tracking-tight">Teleprompter</h1>
        <p className="text-muted-foreground text-xs">
          Paste or upload a script. It follows the live transcript and warns when you drift
          off the time budget.
        </p>
      </div>
      <Teleprompter liveText={liveText} className="min-h-0 flex-1" />
    </section>
  );
}

export default function App() {
  const health = useHealth();
  const { theme, toggle } = useTheme();
  const [orchestratorOpen, setOrchestratorOpen] = useState(false);
  const [view, setView] = useState<AppView>("live");

  return (
    <LiveSessionProvider>
      <AppShell
        health={health}
        view={view}
        onViewChange={setView}
        theme={theme}
        onToggleTheme={toggle}
        onOpenOrchestrator={() => setOrchestratorOpen(true)}
      >
        <div className="grid h-full min-h-0 w-full grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-h-0 min-w-0 flex-col">
            <Workspace view={view} onOpenReport={() => setView("report")} />
          </div>
          <SettingsPane health={health} />
        </div>
      </AppShell>
      <OrchestratorPanel
        open={orchestratorOpen}
        onClose={() => setOrchestratorOpen(false)}
      />
    </LiveSessionProvider>
  );
}
