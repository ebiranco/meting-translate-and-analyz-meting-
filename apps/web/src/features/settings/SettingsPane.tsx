import {
  AudioLines,
  Cloud,
  Gauge,
  HardDrive,
  Languages,
  Radio,
  Volume2,
} from "lucide-react";
import type * as React from "react";
import { useState } from "react";

import { API_BASE_URL, type AdapterInventory } from "@app/shared";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { HealthState } from "@/hooks/use-health";
import { formatRelative } from "@/lib/format";

const ADAPTER_ROWS = [
  {
    key: "stt" as const,
    label: "Speech-to-text",
    target: "faster-whisper",
    icon: AudioLines,
  },
  {
    key: "translation" as const,
    label: "Translation",
    target: "local MT",
    icon: Languages,
  },
  {
    key: "tts" as const,
    label: "Voice output",
    target: "Piper + clone",
    icon: Volume2,
  },
  {
    key: "audio_router" as const,
    label: "Audio routing",
    target: "WASAPI loopback",
    icon: Radio,
  },
];

function SettingRow({
  label,
  description,
  control,
}: {
  label: string;
  description: string;
  control: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-[13px] font-medium">{label}</p>
        <p className="text-muted-foreground text-[11px] leading-snug">{description}</p>
      </div>
      {control}
    </div>
  );
}

export function SettingsPane({ health }: { health: HealthState }) {
  const [microphone, setMicrophone] = useState(true);
  const [systemAudio, setSystemAudio] = useState(true);
  const [autoSummarize, setAutoSummarize] = useState(false);
  const [ttsMode, setTtsMode] = useState<"local" | "cloud-clone">("local");
  const [sttProfile, setSttProfile] = useState("balanced");

  const inventory: AdapterInventory = health.data?.adapters ?? {
    stt: [],
    translation: [],
    tts: [],
    audio_router: [],
  };

  return (
    <aside
      id="settings-panel"
      tabIndex={-1}
      className="border-border/70 bg-card/35 hidden w-[380px] shrink-0 flex-col border-l outline-none xl:flex"
    >
      <div className="border-border/60 flex items-start justify-between gap-3 border-b px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Session setup</h2>
          <p className="text-muted-foreground mt-0.5 text-[11px]">
            Placeholder controls for the live pipeline
          </p>
        </div>
        <Badge variant="warning">Phase 3</Badge>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <Tabs defaultValue="audio">
          <TabsList className="w-full">
            <TabsTrigger value="audio">Audio</TabsTrigger>
            <TabsTrigger value="models">Models</TabsTrigger>
            <TabsTrigger value="voice">Voice</TabsTrigger>
          </TabsList>

          <TabsContent value="audio" className="space-y-4 pt-1">
            <SettingRow
              label="Microphone"
              description="Capture your own voice for translation"
              control={
                <Switch
                  checked={microphone}
                  onCheckedChange={setMicrophone}
                  aria-label="Capture microphone"
                />
              }
            />
            <SettingRow
              label="System audio"
              description="Loopback capture for calls and meetings"
              control={
                <Switch
                  checked={systemAudio}
                  onCheckedChange={setSystemAudio}
                  aria-label="Capture system audio"
                />
              }
            />
            <SelectField label="Input device" defaultValue="default" disabled>
              <option value="default">System default (not enumerated yet)</option>
            </SelectField>
            <p className="text-muted-foreground border-border/60 bg-background/40 rounded-md border border-dashed px-3 py-2 text-[11px]">
              Device enumeration is provided by the <code className="font-mono">AudioRouter</code>{" "}
              adapter. The WASAPI implementation arrives in Phase 2.
            </p>
          </TabsContent>

          <TabsContent value="models" className="space-y-4 pt-1">
            <SelectField
              label="STT profile"
              value={sttProfile}
              onChange={(event) => setSttProfile(event.target.value)}
              hint="Profiles map to faster-whisper tiny / small / medium on CPU."
            >
              <option value="low">Low — tiny · 2 threads</option>
              <option value="balanced">Balanced — small · 4 threads</option>
              <option value="quality">Quality — medium · 4 threads</option>
            </SelectField>
            <SelectField label="Compute type" defaultValue="int8" disabled>
              <option value="int8">int8 (CPU only)</option>
            </SelectField>
            <SelectField label="Translation engine" defaultValue="local-mt" disabled>
              <option value="local-mt">Local MT (adapter pending)</option>
            </SelectField>
            <SettingRow
              label="Auto meeting summary"
              description="Generate notes and action items after a session"
              control={
                <Switch
                  checked={autoSummarize}
                  onCheckedChange={setAutoSummarize}
                  aria-label="Auto meeting summary"
                />
              }
            />
            <div className="text-muted-foreground border-border/60 bg-background/40 flex items-start gap-2 rounded-md border border-dashed px-3 py-2 text-[11px]">
              <HardDrive className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                Models are loaded from <code className="font-mono">apps/server/models</code>.
                Nothing is downloaded automatically in Phase 1.
              </span>
            </div>
          </TabsContent>

          <TabsContent value="voice" className="space-y-4 pt-1">
            <SelectField
              label="TTS strategy"
              value={ttsMode}
              onChange={(event) => setTtsMode(event.target.value as "local" | "cloud-clone")}
              hint="Hybrid by design: Piper locally, cloud cloning when enabled."
            >
              <option value="local">Local — Piper (offline)</option>
              <option value="cloud-clone">Cloud — voice cloning API</option>
            </SelectField>

            {ttsMode === "local" ? (
              <SelectField label="Piper voice" defaultValue="en_US-amy-low" disabled>
                <option value="en_US-amy-low">en_US · amy (low)</option>
              </SelectField>
            ) : (
              <div className="border-border/60 bg-background/40 space-y-2 rounded-md border border-dashed px-3 py-2">
                <p className="flex items-center gap-1.5 text-[11px] font-medium">
                  <Cloud className="size-3.5" aria-hidden="true" />
                  Cloud cloning is opt-in
                </p>
                <p className="text-muted-foreground text-[11px] leading-snug">
                  Credentials stay in <code className="font-mono">apps/server/.env</code>. Audio
                  only leaves the machine when this mode is selected.
                </p>
                <Badge variant="outline">not configured</Badge>
              </div>
            )}

            <SettingRow
              label="Duck system audio"
              description="Lower other apps while translated speech plays"
              control={<Switch disabled aria-label="Duck system audio" />}
            />
          </TabsContent>
        </Tabs>

        <Card className="gap-3 py-4">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5">
                <Gauge className="text-muted-foreground size-3.5" aria-hidden="true" />
                Adapter inventory
              </span>
              <Badge variant="outline">0 registered</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 px-4">
            {ADAPTER_ROWS.map((row) => {
              const registered = inventory[row.key].length;
              return (
                <div key={row.key} className="flex items-center gap-2 text-[11px]">
                  <row.icon className="text-muted-foreground size-3.5" aria-hidden="true" />
                  <span className="text-muted-foreground flex-1">{row.label}</span>
                  <span className="font-mono text-[10px]">{row.target}</span>
                  <span
                    className={
                      registered > 0
                        ? "bg-success size-1.5 rounded-full"
                        : "bg-muted-foreground/40 size-1.5 rounded-full"
                    }
                    title={registered > 0 ? `${registered} registered` : "Not registered"}
                  />
                </div>
              );
            })}
            <p className="text-muted-foreground/70 border-border/60 border-t pt-2 text-[10px] leading-snug">
              Abstract interfaces exist in the backend; implementations are intentionally
              out of scope for this phase.
            </p>
          </CardContent>
        </Card>

        <div className="text-muted-foreground space-y-1 text-[10px]">
          <p className="flex items-center justify-between gap-2">
            <span>API</span>
            <span className="truncate font-mono">{API_BASE_URL}</span>
          </p>
          <p className="flex items-center justify-between gap-2">
            <span>Last check</span>
            <span className="font-mono">{formatRelative(health.checkedAt?.toISOString())}</span>
          </p>
          <p className="flex items-center justify-between gap-2">
            <span>Backend</span>
            <span className="font-mono">
              {health.data ? `v${health.data.version} · ${health.data.environment}` : "offline"}
            </span>
          </p>
        </div>
      </div>

      <footer className="border-border/60 text-muted-foreground border-t px-5 py-3 text-[10px]">
        The live pipeline connects faster-whisper, translation, Piper and WASAPI routing.
      </footer>
    </aside>
  );
}
