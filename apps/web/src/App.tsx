import { useState } from "react";

import { AppShell } from "@/components/layout/AppShell";
import { OrchestratorPanel } from "@/features/orchestrator/OrchestratorPanel";
import { SettingsPane } from "@/features/settings/SettingsPane";
import { TranslationPane } from "@/features/translation/TranslationPane";
import { useHealth } from "@/hooks/use-health";

export default function App() {
  const health = useHealth();
  const [orchestratorOpen, setOrchestratorOpen] = useState(false);

  return (
    <>
      <AppShell health={health} onOpenOrchestrator={() => setOrchestratorOpen(true)}>
        <div className="grid h-full min-h-0 w-full grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px]">
          <TranslationPane />
          <SettingsPane health={health} />
        </div>
      </AppShell>
      <OrchestratorPanel
        open={orchestratorOpen}
        onClose={() => setOrchestratorOpen(false)}
      />
    </>
  );
}
