import { AppShell } from "@/components/layout/AppShell";
import { SettingsPane } from "@/features/settings/SettingsPane";
import { TranslationPane } from "@/features/translation/TranslationPane";
import { useHealth } from "@/hooks/use-health";

export default function App() {
  const health = useHealth();

  return (
    <AppShell health={health}>
      <div className="grid h-full min-h-0 w-full grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px]">
        <TranslationPane />
        <SettingsPane health={health} />
      </div>
    </AppShell>
  );
}
