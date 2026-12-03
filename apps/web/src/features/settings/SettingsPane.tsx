import {
  AudioLines,
  Cloud,
  Gauge,
  HardDrive,
  Languages,
  Loader2,
  Radio,
  Volume2,
} from "lucide-react";
import type * as React from "react";
import { useCallback, useEffect, useState } from "react";

import {
  API_BASE_URL,
  STT_PROFILES,
  type AdapterInventory,
  type SettingsView,
} from "@app/shared";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AudioDevicesPanel } from "@/features/audio/AudioDevicesPanel";
import { DevicePicker } from "@/features/audio/DevicePicker";
import type { HealthState } from "@/hooks/use-health";
import { useLiveSession } from "@/hooks/use-live-session";
import { fetchSettings, fetchTtsVoices, updateSetting } from "@/lib/api";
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
  const {
    devices,
    devicesLoading,
    inputs,
    inputDeviceId,
    setInputDeviceId,
    refreshDevices,
    recording,
  } = useLiveSession();
  const [microphone, setMicrophone] = useState(true);
  const [systemAudio, setSystemAudio] = useState(true);
  const [autoSummarize, setAutoSummarize] = useState(false);
  const [sttProfile, setSttProfile] = useState<keyof typeof STT_PROFILES>("balanced");
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [voices, setVoices] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inventory: AdapterInventory = health.data?.adapters ?? {
    stt: [],
    translation: [],
    tts: [],
    audio_router: [],
  };
  const registered = Object.values(inventory).reduce((total, ids) => total + ids.length, 0);

  const load = useCallback(async () => {
    try {
      const [next, voiceList] = await Promise.all([
        fetchSettings(),
        fetchTtsVoices().catch(() => ({ voices: [] })),
      ]);
      setSettings(next);
      setVoices(voiceList.voices);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load settings");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const applySetting = useCallback(async (key: "tts_mode" | "tts_voice", value: string) => {
    setSaving(true);
    setError(null);
    try {
      const next = await updateSetting(key, value);
      setSettings(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the setting");
    } finally {
      setSaving(false);
    }
  }, []);

  const ttsMode = settings?.ttsMode === "cloud-clone" ? "cloud-clone" : "local";
  const ttsVoice = settings?.ttsVoice ?? "";
  const voiceOptions = voices.includes(ttsVoice) || !ttsVoice ? voices : [ttsVoice, ...voices];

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
            Devices, models and voice output for the live pipeline
          </p>
        </div>
        <Badge variant={saving ? "warning" : settings ? "success" : "outline"}>
          {saving ? (
            <span className="flex items-center gap-1">
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              Saving
            </span>
          ) : settings ? (
            "Live"
          ) : (
            "Offline"
          )}
        </Badge>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <Tabs defaultValue="audio">
          <TabsList className="w-full">
            <TabsTrigger value="audio">Audio</TabsTrigger>
            <TabsTrigger value="devices">Devices</TabsTrigger>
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
            <DevicePicker
              label="Quick input picker"
              devices={inputs}
              value={inputDeviceId}
              onChange={setInputDeviceId}
              disabled={recording}
              hint={
                devicesLoading
                  ? "Enumerating devices…"
                  : `${inputs.length} browser input(s) · ${devices?.loopback.length ?? 0} loopback endpoint(s)`
              }
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-muted-foreground text-[11px]">
                Loopback capture uses the WASAPI router; the browser mic feeds the live stream.
                Output routing and mix levels live in the Devices tab.
              </p>
              <button
                type="button"
                onClick={refreshDevices}
                disabled={devicesLoading || recording}
                className="border-border/70 bg-card/60 hover:bg-accent rounded-md border px-2 py-1 text-[10px] disabled:opacity-50"
              >
                Refresh
              </button>
            </div>
          </TabsContent>

          <TabsContent value="devices" className="space-y-4 pt-1">
            <AudioDevicesPanel />
          </TabsContent>

          <TabsContent value="models" className="space-y-4 pt-1">
            <SelectField
              label="STT profile"
              value={sttProfile}
              onChange={(event) => setSttProfile(event.target.value as keyof typeof STT_PROFILES)}
              hint={`faster-whisper ${STT_PROFILES[sttProfile].model} · int8 · ${
                STT_PROFILES[sttProfile].cpuThreads
              } CPU threads`}
            >
              <option value="low">Low — tiny · 2 threads</option>
              <option value="balanced">Balanced — small · 4 threads</option>
              <option value="quality">Quality — medium · 4 threads</option>
            </SelectField>
            <SelectField label="Compute type" defaultValue="int8" disabled>
              <option value="int8">int8 (CPU only)</option>
            </SelectField>
            <SelectField
              label="Translation engine"
              value={settings?.translatorEngine ?? "local-mt"}
              disabled
            >
              <option value="local-mt">Local MT (offline)</option>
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
                Nothing is downloaded automatically; a missing model degrades one adapter only.
              </span>
            </div>
          </TabsContent>

          <TabsContent value="voice" className="space-y-4 pt-1">
            <SelectField
              label="TTS strategy"
              value={ttsMode}
              onChange={(event) => void applySetting("tts_mode", event.target.value)}
              disabled={saving}
              hint="Hybrid by design: Piper locally, cloud cloning when enabled."
            >
              <option value="local">Local — Piper (offline)</option>
              <option value="cloud-clone">Cloud — voice cloning API</option>
            </SelectField>

            {ttsMode === "local" ? (
              <SelectField
                label="Piper voice"
                value={ttsVoice}
                onChange={(event) => void applySetting("tts_voice", event.target.value)}
                disabled={saving || voiceOptions.length === 0}
                hint="Applied to the live adapter immediately, no restart."
              >
                {voiceOptions.length === 0 ? (
                  <option value={ttsVoice}>{ttsVoice || "No voices installed"}</option>
                ) : null}
                {voiceOptions.map((voice) => (
                  <option key={voice} value={voice}>
                    {voice}
                  </option>
                ))}
              </SelectField>
            ) : (
              <div className="border-border/60 bg-background/40 space-y-2 rounded-md border border-dashed px-3 py-2">
                <p className="flex items-center gap-1.5 text-[11px] font-medium">
                  <Cloud className="size-3.5" aria-hidden="true" />
                  Cloud cloning is opt-in
                </p>
                <p className="text-muted-foreground text-[11px] leading-snug">
                  Credentials stay in <code className="font-mono">apps/server/.env</code>. Audio
                  only leaves the machine when this mode is selected, and Piper is used as the
                  fallback.
                </p>
                <Badge variant="outline">
                  {settings?.ttsLoaded ? "adapter loaded" : "not loaded"}
                </Badge>
              </div>
            )}

            <SettingRow
              label="Duck system audio"
              description="Lower other apps while translated speech plays"
              control={<Switch disabled aria-label="Duck system audio" />}
            />
          </TabsContent>
        </Tabs>

        {error ? (
          <p
            role="alert"
            className="border-destructive/30 bg-destructive/10 text-destructive rounded-md border px-3 py-2 text-[11px]"
          >
            {error}
          </p>
        ) : null}

        <Card className="gap-3 py-4">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5">
                <Gauge className="text-muted-foreground size-3.5" aria-hidden="true" />
                Adapter inventory
              </span>
              <Badge variant={registered > 0 ? "success" : "outline"}>{registered} registered</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 px-4">
            {ADAPTER_ROWS.map((row) => {
              const count = inventory[row.key].length;
              return (
                <div key={row.key} className="flex items-center gap-2 text-[11px]">
                  <row.icon className="text-muted-foreground size-3.5" aria-hidden="true" />
                  <span className="text-muted-foreground flex-1">{row.label}</span>
                  <span className="font-mono text-[10px]">{row.target}</span>
                  <span
                    className={
                      count > 0
                        ? "bg-success size-1.5 rounded-full"
                        : "bg-muted-foreground/40 size-1.5 rounded-full"
                    }
                    title={
                      count > 0
                        ? `${count} registered: ${inventory[row.key].join(", ")}`
                        : "Not registered"
                    }
                  />
                </div>
              );
            })}
            <p className="text-muted-foreground/70 border-border/60 border-t pt-2 text-[10px] leading-snug">
              Concrete engines register at startup; a missing model degrades one capability
              without stopping the app.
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
        faster-whisper · local MT · Piper · WASAPI routing — all on CPU.
      </footer>
    </aside>
  );
}
