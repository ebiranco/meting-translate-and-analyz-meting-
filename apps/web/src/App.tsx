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
import { useServiceModes } from "@/hooks/use-service-modes";
import { useTheme } from "@/hooks/use-theme";
import { useI18n } from "@/lib/i18n";

function Workspace({ view, onOpenReport }: { view: AppView; onOpenReport: () => void }) {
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
  const { t } = useI18n();
  return (
    <section className="enter-up flex min-h-0 min-w-0 flex-1 flex-col p-4 sm:p-5">
      <div className="mb-3">
        <h1 className="text-gradient text-lg font-semibold tracking-tight">{t("tele.title")}</h1>
        <p className="text-muted-foreground mt-0.5 max-w-2xl text-xs leading-relaxed">
          {t("tele.subtitle")}
        </p>
      </div>
      <Teleprompter liveText={liveText} className="min-h-0 flex-1" />
    </section>
  );
}

export default function App() {
  const health = useHealth();
  const { theme, toggle } = useTheme();
  const { t } = useI18n();
  const modes = useServiceModes();
  const [orchestratorOpen, setOrchestratorOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
        onOpenSettings={() => setSettingsOpen(true)}
        modes={modes}
      >
        <div className="grid h-full min-h-0 w-full grid-rows-[minmax(0,1fr)] grid-cols-1 xl:grid-cols-[minmax(0,1fr)_400px]">
          <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
            <Workspace view={view} onOpenReport={() => setView("report")} />
          </div>
          <SettingsPane
            health={health}
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
          />
        </div>
      </AppShell>

      {settingsOpen ? (
        <button
          type="button"
          aria-label={t("action.close")}
          onClick={() => setSettingsOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/45 backdrop-blur-sm xl:hidden"
        />
      ) : null}

      <OrchestratorPanel open={orchestratorOpen} onClose={() => setOrchestratorOpen(false)} />
    </LiveSessionProvider>
  );
}
