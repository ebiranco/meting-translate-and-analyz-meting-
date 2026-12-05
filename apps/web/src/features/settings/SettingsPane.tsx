import {
  AudioLines,
  Check,
  Cloud,
  CloudCog,
  Gauge,
  HardDrive,
  Languages,
  Loader2,
  LockKeyhole,
  PlugZap,
  Radio,
  Server,
  ShieldCheck,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";
import type * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  API_BASE_URL,
  STT_PROFILES,
  type AdapterInventory,
  type ConnectionService,
  type ConnectionState,
  type ConnectionTestResult,
  type ServiceMode,
  type ServiceModes,
  type SettingsView,
} from "@app/shared";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AudioDevicesPanel } from "@/features/audio/AudioDevicesPanel";
import { DevicePicker } from "@/features/audio/DevicePicker";
import type { HealthState } from "@/hooks/use-health";
import { useLiveSession } from "@/hooks/use-live-session";
import { announceSettings, DEFAULT_MODES } from "@/hooks/use-service-modes";
import { fetchSettings, fetchTtsVoices, testAllConnections, testConnection, updateSetting } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { publishWidgetPrefs, readWidgetPrefs, type WidgetPrefs } from "@/lib/widget-prefs";
import { cn } from "@/lib/utils";
import { formatRelative } from "@/lib/format";

const ADAPTER_ROWS = [
  { key: "stt" as const, label: "Speech-to-text", target: "faster-whisper", icon: AudioLines },
  { key: "translation" as const, label: "Translation", target: "local + cloud MT", icon: Languages },
  { key: "tts" as const, label: "Voice output", target: "Piper + clone", icon: Volume2 },
  {
    key: "audio_router" as const,
    label: "Audio routing",
    target: "WASAPI loopback",
    icon: Radio,
  },
];

const PROVIDERS: Record<ConnectionService, Array<{ id: string; label: string }>> = {
  cloning: [
    { id: "elevenlabs", label: "ElevenLabs" },
    { id: "vocalingo", label: "VocaLingo" },
    { id: "openai-compatible", label: "OpenAI-compatible" },
  ],
  tts: [
    { id: "elevenlabs", label: "ElevenLabs" },
    { id: "azure", label: "Azure TTS" },
    { id: "openai", label: "OpenAI TTS" },
  ],
  translation: [
    { id: "deepl", label: "DeepL" },
    { id: "google", label: "Google Translate" },
    { id: "openai", label: "OpenAI" },
  ],
};

const SERVICE_META: Array<{
  key: ConnectionService;
  titleKey: MessageKey;
  icon: typeof Volume2;
}> = [
  { key: "cloning", titleKey: "settings.cloudClone", icon: Sparkles },
  { key: "tts", titleKey: "settings.voice", icon: Volume2 },
  { key: "translation", titleKey: "settings.mode.translation", icon: Languages },
];

const MODE_ROWS: Array<{
  key: keyof ServiceModes;
  labelKey: MessageKey;
  icon: typeof AudioLines;
}> = [
  { key: "stt", labelKey: "settings.mode.stt", icon: AudioLines },
  { key: "translation", labelKey: "settings.mode.translation", icon: Languages },
  { key: "tts", labelKey: "settings.mode.tts", icon: Volume2 },
  { key: "cloning", labelKey: "settings.mode.cloning", icon: Sparkles },
];

const LANGUAGES: Array<{ code: string; label: string }> = [
  { code: "auto", label: "Auto-detect" },
  { code: "en", label: "English" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "zh", label: "Chinese (Simplified)" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "ar", label: "Arabic" },
  { code: "ru", label: "Russian" },
  { code: "pt", label: "Portuguese" },
  { code: "it", label: "Italian" },
  { code: "hi", label: "Hindi" },
  { code: "fa", label: "Persian" },
  { code: "tr", label: "Turkish" },
  { code: "nl", label: "Dutch" },
  { code: "pl", label: "Polish" },
  { code: "uk", label: "Ukrainian" },
  { code: "vi", label: "Vietnamese" },
  { code: "th", label: "Thai" },
];

interface ApiForm {
  provider: string;
  apiKey: string;
  baseUrl: string;
  model: string;
}

interface TestState {
  status: "idle" | "testing" | "ok" | "error";
  detail?: string;
  latencyMs?: number | null;
}

function defaultForms(): Record<ConnectionService, ApiForm> {
  return {
    cloning: { provider: "elevenlabs", apiKey: "", baseUrl: "", model: "" },
    tts: { provider: "elevenlabs", apiKey: "", baseUrl: "", model: "" },
    translation: { provider: "deepl", apiKey: "", baseUrl: "", model: "" },
  };
}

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
        <p className="text-sm font-medium">{label}</p>
        <p className="text-muted-foreground text-sm leading-snug">{description}</p>
      </div>
      {control}
    </div>
  );
}

function ModeSwitch({
  value,
  onChange,
  disabledCloud,
  localLabel,
  cloudLabel,
}: {
  value: ServiceMode;
  onChange: (mode: ServiceMode) => void;
  disabledCloud?: boolean;
  localLabel: string;
  cloudLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Local or cloud"
      className="bg-muted/50 relative grid grid-cols-2 gap-0.5 rounded-lg border p-0.5"
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0.5 w-[calc(50%-2px)] rounded-md bg-gradient-to-b from-white to-white/70 shadow-sm transition-transform duration-300 dark:from-white/16 dark:to-white/6",
          value === "cloud" ? "translate-x-[calc(100%+2px)]" : "translate-x-0",
          "rtl:translate-x-0",
          value === "cloud" && "rtl:-translate-x-[calc(100%+2px)]",
        )}
      />
      {(["local", "cloud"] as const).map((mode) => {
        const disabled = mode === "cloud" && disabledCloud;
        const active = value === mode;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(mode)}
            title={disabled ? undefined : mode === "local" ? localLabel : cloudLabel}
            className={cn(
              "relative z-10 flex items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors",
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              disabled && "cursor-not-allowed opacity-40",
            )}
          >
            {mode === "cloud" ? <Cloud className="size-3" /> : <Server className="size-3" />}
            {mode === "cloud" ? cloudLabel : localLabel}
          </button>
        );
      })}
    </div>
  );
}

type MixSliderProps = {
  label: string;
  hint: string;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  min?: number;
  max?: number;
  step?: number;
};

function MixSlider({
  label,
  hint,
  value,
  onChange,
  disabled,
  min = 0,
  max = 100,
  step = 5,
}: MixSliderProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-muted-foreground font-mono text-xs">{value}%</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        disabled={disabled}
        className="accent-primary h-1.5 w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
      />
      {hint ? <p className="text-muted-foreground text-xs leading-snug">{hint}</p> : null}
    </div>
  );
}

export function SettingsPane({
  health,
  open = false,
  onClose,
}: {
  health: HealthState;
  open?: boolean;
  onClose?: () => void;
}) {
  const { t } = useI18n();
  const {
    devices,
    devicesLoading,
    inputs,
    inputDeviceId,
    setInputDeviceId,
    refreshDevices,
    recording,
    setSourceLanguage,
    setTargetLanguage,
  } = useLiveSession();
  const [microphone, setMicrophone] = useState(true);
  const [systemAudio, setSystemAudio] = useState(true);
  const [autoSummarize, setAutoSummarize] = useState(false);
  const [sttProfile, setSttProfile] = useState<keyof typeof STT_PROFILES>("balanced");
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [modes, setModes] = useState<ServiceModes>(DEFAULT_MODES);
  const [connections, setConnections] = useState<ConnectionState[]>([]);
  const [voices, setVoices] = useState<string[]>([]);
  const [forms, setForms] = useState<Record<ConnectionService, ApiForm>>(defaultForms);
  const [tests, setTests] = useState<Record<string, TestState>>({});
  const [testingAll, setTestingAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /* Audio mix & language state (0-100 for sliders, persisted as 0-1 strings). */
  const [sourceLanguage, setSourceLanguageState] = useState("fa");
  const [targetLanguage, setTargetLanguageState] = useState("en");
  const [mixMyTranslated, setMixMyTranslated] = useState(100);
  const [mixMyOriginal, setMixMyOriginal] = useState(20);
  const [mixTheirCloned, setMixTheirCloned] = useState(100);
  const [mixTheirOriginal, setMixTheirOriginal] = useState(20);
  const mixInitialized = useRef(false);

  /* Widget appearance lives in localStorage (presentation-only, no backend). */
  const [widgetPrefs, setWidgetPrefs] = useState<WidgetPrefs>(readWidgetPrefs);

  const updateWidgetPrefs = useCallback((patch: Partial<WidgetPrefs>) => {
    setWidgetPrefs(publishWidgetPrefs(patch));
  }, []);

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
      setModes({ ...DEFAULT_MODES, ...(next.modes ?? {}) });
      setConnections(next.connections ?? []);
      setVoices(voiceList.voices);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load settings");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!settings || mixInitialized.current) return;
    mixInitialized.current = true;
    const overrides = settings.overrides ?? {};
    const percent = (value: string | undefined, fallback: number): number => {
      if (value === undefined || value === null) return fallback;
      const parsed = Number(value);
      return Number.isFinite(parsed) ? Math.min(100, Math.max(0, Math.round(parsed * 100))) : fallback;
    };
    if (overrides.source_language != null) setSourceLanguageState(overrides.source_language);
    if (overrides.target_language != null) setTargetLanguageState(overrides.target_language);
    setMixMyTranslated(percent(overrides.mix_my_translated, 100));
    setMixMyOriginal(percent(overrides.mix_my_original, 20));
    setMixTheirCloned(percent(overrides.mix_their_cloned, 100));
    setMixTheirOriginal(percent(overrides.mix_their_original, 20));
  }, [settings]);

  const applySetting = useCallback(
    async (key: string, value: string) => {
      setSaving(true);
      setError(null);
      try {
        const next = await updateSetting(key, value);
        setSettings(next);
        setModes({ ...DEFAULT_MODES, ...(next.modes ?? {}) });
        setConnections(next.connections ?? []);
        announceSettings(next);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Could not save the setting");
      } finally {
        setSaving(false);
      }
    },
    [],
  );

  const applyMode = useCallback(
    (service: keyof ServiceModes, mode: ServiceMode) => {
      setModes((current) => ({ ...current, [service]: mode }));
      const key = service === "tts" ? "tts_mode" : `${service}_mode`;
      const value = service === "tts" ? (mode === "cloud" ? "cloud-clone" : "local") : mode;
      void applySetting(key, value);
    },
    [applySetting],
  );

  const handleLanguage = useCallback(
    async (key: "source_language" | "target_language", value: string) => {
      await applySetting(key, value);
      if (key === "source_language") {
        setSourceLanguageState(value);
        void setSourceLanguage(value);
      } else {
        setTargetLanguageState(value);
        void setTargetLanguage(value);
      }
    },
    [applySetting, setSourceLanguage, setTargetLanguage],
  );

  const handleMix = useCallback(
    async (key: string, value: number) => {
      await applySetting(key, String(value / 100));
    },
    [applySetting],
  );

  const ttsVoice = settings?.ttsVoice ?? "";
  const voiceOptions = voices.includes(ttsVoice) || !ttsVoice ? voices : [ttsVoice, ...voices];

  const configuredByService = useMemo(() => {
    const map: Partial<Record<ConnectionService, ConnectionState>> = {};
    for (const item of connections) map[item.service] = item;
    return map;
  }, [connections]);

  const updateForm = (service: ConnectionService, patch: Partial<ApiForm>) => {
    setForms((current) => ({ ...current, [service]: { ...current[service], ...patch } }));
  };

  const runTest = async (service: ConnectionService) => {
    const form = forms[service];
    setTests((current) => ({ ...current, [service]: { status: "testing" } }));
    try {
      const result: ConnectionTestResult = await testConnection({
        service,
        provider: form.provider,
        apiKey: form.apiKey.trim() || null,
        baseUrl: form.baseUrl.trim() || null,
        model: form.model.trim() || null,
      });
      setTests((current) => ({
        ...current,
        [service]: {
          status: result.ok ? "ok" : "error",
          detail: result.detail,
          latencyMs: result.latencyMs,
        },
      }));
    } catch (caught) {
      setTests((current) => ({
        ...current,
        [service]: {
          status: "error",
          detail: caught instanceof Error ? caught.message : "Request failed",
        },
      }));
    }
  };

  const runTestAll = async () => {
    setTestingAll(true);
    try {
      const response = await testAllConnections();
      const next: Record<string, TestState> = { ...tests };
      for (const result of response.results) {
        next[result.service] = {
          status: result.ok ? "ok" : "error",
          detail: result.detail,
          latencyMs: result.latencyMs,
        };
      }
      if (response.results.length === 0) {
        next.all = { status: "idle", detail: t("settings.notConfigured") };
      }
      setTests(next);
    } catch (caught) {
      setTests((current) => ({
        ...current,
        all: {
          status: "error",
          detail: caught instanceof Error ? caught.message : "Request failed",
        },
      }));
    } finally {
      setTestingAll(false);
    }
  };

  const cloudSttAvailable = inventory.stt.some((id) => id.startsWith("cloud"));

  return (
    <>
      <aside
        id="settings-panel"
        tabIndex={-1}
        aria-label={t("settings.title")}
        className={cn(
          "glass-strong fixed inset-y-0 end-0 z-40 flex h-full min-h-0 w-[min(420px,94vw)] shrink-0 flex-col border-s outline-none transition-transform duration-300 ease-out",
          "xl:static xl:z-auto xl:h-full xl:w-[400px] xl:translate-x-0",
          open ? "translate-x-0" : "translate-x-full rtl:-translate-x-full",
        )}
      >
        <div className="border-border/50 flex items-start justify-between gap-3 border-b px-5 py-4">
          <div>
            <h2 className="text-gradient text-sm font-semibold tracking-tight">
              {t("settings.title")}
            </h2>
            <p className="text-muted-foreground mt-0.5 text-sm">{t("settings.subtitle")}</p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={saving ? "warning" : settings ? "success" : "outline"}>
              {saving ? (
                <span className="flex items-center gap-1">
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                  {t("settings.saving")}
                </span>
              ) : settings ? (
                t("settings.live")
              ) : (
                t("settings.offline")
              )}
            </Badge>
            <Button
              variant="ghost"
              size="icon"
              className="size-7 xl:hidden"
              aria-label={t("action.close")}
              onClick={onClose}
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-5">
          <Tabs defaultValue="general">
            <TabsList className="grid h-auto w-full grid-cols-3 gap-1">
              <TabsTrigger value="general">{t("settings.tab.general")}</TabsTrigger>
              <TabsTrigger value="audio">{t("settings.tab.audio")}</TabsTrigger>
              <TabsTrigger value="api">{t("settings.tab.api")}</TabsTrigger>
              <TabsTrigger value="modes">{t("settings.tab.modes")}</TabsTrigger>
              <TabsTrigger value="language">{t("settings.tab.language")}</TabsTrigger>
              <TabsTrigger value="widget">{t("settings.tab.widget")}</TabsTrigger>
            </TabsList>

            <TabsContent value="general" className="space-y-4 pt-3">
              <div className="glass rounded-xl border p-3.5">
                <SettingRow
                  label={t("settings.microphone")}
                  description={t("settings.microphoneHint")}
                  control={
                    <Switch
                      checked={microphone}
                      onCheckedChange={setMicrophone}
                      aria-label={t("settings.microphone")}
                    />
                  }
                />
              </div>
              <div className="glass rounded-xl border p-3.5">
                <SettingRow
                  label={t("settings.systemAudio")}
                  description={t("settings.systemAudioHint")}
                  control={
                    <Switch
                      checked={systemAudio}
                      onCheckedChange={setSystemAudio}
                      aria-label={t("settings.systemAudio")}
                    />
                  }
                />
              </div>
              <SelectField
                label={t("settings.sttProfile")}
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
              <SelectField
                label={t("settings.compute")}
                defaultValue="int8"
                disabled
                hint={t("settings.computeHint")}
              >
                <option value="int8">int8 (CPU only)</option>
              </SelectField>
              <SelectField
                label={t("settings.translationEngine")}
                value={settings?.translatorEngine ?? "local-mt"}
                disabled
              >
                <option value="local-mt">Local MT (offline)</option>
              </SelectField>
              <SelectField
                label={t("settings.piperVoice")}
                value={ttsVoice}
                onChange={(event) => void applySetting("tts_voice", event.target.value)}
                hint={t("settings.voice")}
                disabled={saving || voiceOptions.length === 0}
              >
                {voiceOptions.length === 0 ? <option value="">{t("action.loading")}</option> : null}
                {voiceOptions.map((voice) => (
                  <option key={voice} value={voice}>
                    {voice}
                  </option>
                ))}
              </SelectField>
              <div className="glass rounded-xl border p-3.5">
                <SettingRow
                  label={t("settings.autoSummary")}
                  description={t("settings.autoSummaryHint")}
                  control={
                    <Switch
                      checked={autoSummarize}
                      onCheckedChange={setAutoSummarize}
                      aria-label={t("settings.autoSummary")}
                    />
                  }
                />
              </div>
              <div className="text-muted-foreground border-border/60 bg-background/40 flex items-start gap-2 rounded-xl border border-dashed px-3 py-2 text-sm">
                <HardDrive className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{t("settings.modelsNote")}</span>
              </div>
            </TabsContent>

            <TabsContent value="audio" className="space-y-4 pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-muted-foreground text-sm">
                  {t("live.inputsAvailable", { count: inputs.length })}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void refreshDevices()}
                  disabled={devicesLoading || recording}
                  aria-busy={devicesLoading}
                >
                  {devicesLoading ? <Loader2 className="animate-spin" /> : <Radio />}
                  {t("live.refreshDevices")}
                </Button>
              </div>
              <DevicePicker
                label={t("live.inputDevice")}
                devices={inputs}
                value={inputDeviceId}
                onChange={setInputDeviceId}
                disabled={recording}
                hint={
                  devicesLoading
                    ? t("live.enumerating")
                    : `${inputs.length} inputs · ${devices?.loopback.length ?? 0} loopback`
                }
              />
              <AudioDevicesPanel />
            </TabsContent>

            <TabsContent value="api" className="space-y-3 pt-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-semibold">
                    <PlugZap className="size-3.5 text-primary" aria-hidden="true" />
                    {t("settings.apiPanelTitle")}
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-xs leading-snug">
                    {t("settings.apiPanelHint")}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void runTestAll()}
                  disabled={testingAll}
                  aria-busy={testingAll}
                  className="shrink-0"
                >
                  {testingAll ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
                  {testingAll ? t("action.testing") : t("action.testAll")}
                </Button>
              </div>

              {SERVICE_META.map(({ key, titleKey, icon: Icon }) => {
                const form = forms[key];
                const state = tests[key] ?? { status: "idle" as const };
                const configured = configuredByService[key]?.configured;
                return (
                  <Card key={key} className="glass gap-2 overflow-hidden border py-0">
                    <CardHeader className="border-border/40 flex flex-row items-center justify-between gap-2 border-b px-3.5 py-2.5">
                      <CardTitle className="flex items-center gap-1.5 text-xs font-semibold">
                        <Icon className="text-primary size-3.5" aria-hidden="true" />
                        {t(titleKey)}
                      </CardTitle>
                      <span
                        className={cn(
                          "flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs font-medium",
                          state.status === "ok"
                            ? "border-success/30 bg-success/10 text-success"
                            : state.status === "error"
                              ? "border-destructive/30 bg-destructive/10 text-destructive"
                              : state.status === "testing"
                                ? "border-primary/30 bg-primary/10 text-primary"
                                : configured
                                  ? "border-sky-400/30 bg-sky-400/10 text-sky-500"
                                  : "border-border text-muted-foreground",
                        )}
                      >
                        {state.status === "ok"
                          ? t("settings.connected")
                          : state.status === "error"
                            ? t("settings.connectionError")
                            : state.status === "testing"
                              ? t("action.testing")
                              : configured
                                ? t("settings.configured")
                                : t("settings.notConfigured")}
                      </span>
                    </CardHeader>
                    <CardContent className="space-y-2 px-3.5 py-3">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="text-muted-foreground text-xs font-medium">
                            {t("settings.provider")}
                          </span>
                          <select
                            value={form.provider}
                            onChange={(event) => updateForm(key, { provider: event.target.value })}
                            className="border-input bg-background/60 focus-visible:ring-ring/40 h-8 w-full rounded-lg border px-2 text-sm outline-none focus-visible:ring-2"
                          >
                            {PROVIDERS[key].map((provider) => (
                              <option key={provider.id} value={provider.id}>
                                {provider.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="text-muted-foreground text-xs font-medium">
                            {t("settings.model")}
                          </span>
                          <input
                            value={form.model}
                            onChange={(event) => updateForm(key, { model: event.target.value })}
                            placeholder="default"
                            className="border-input bg-background/60 focus-visible:ring-ring/40 h-8 w-full rounded-lg border px-2 font-mono text-sm outline-none focus-visible:ring-2"
                          />
                        </label>
                      </div>
                      <label className="block space-y-1">
                        <span className="text-muted-foreground flex items-center gap-1 text-xs font-medium">
                          <LockKeyhole className="size-2.5" aria-hidden="true" />
                          {t("settings.apiKey")}
                        </span>
                        <input
                          type="password"
                          autoComplete="off"
                          spellCheck={false}
                          value={form.apiKey}
                          onChange={(event) => updateForm(key, { apiKey: event.target.value })}
                          placeholder={t("settings.keyPlaceholder")}
                          className="border-input bg-background/60 focus-visible:ring-ring/40 h-8 w-full rounded-lg border px-2 font-mono text-sm outline-none focus-visible:ring-2"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-muted-foreground text-xs font-medium">
                          {t("settings.baseUrl")}
                        </span>
                        <input
                          value={form.baseUrl}
                          onChange={(event) => updateForm(key, { baseUrl: event.target.value })}
                          placeholder={t("settings.basePlaceholder")}
                          className="border-input bg-background/60 focus-visible:ring-ring/40 h-8 w-full rounded-lg border px-2 font-mono text-sm outline-none focus-visible:ring-2"
                        />
                      </label>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void runTest(key)}
                          disabled={state.status === "testing"}
                          aria-busy={state.status === "testing"}
                        >
                          {state.status === "testing" ? (
                            <Loader2 className="animate-spin" />
                          ) : state.status === "ok" ? (
                            <Check />
                          ) : (
                            <PlugZap />
                          )}
                          {state.status === "testing" ? t("action.testing") : t("action.test")}
                        </Button>
                        {state.detail ? (
                          <span
                            className={cn(
                              "truncate text-xs",
                              state.status === "error"
                                ? "text-destructive"
                                : "text-muted-foreground",
                            )}
                            title={state.detail}
                          >
                            {state.status === "ok" && state.latencyMs != null
                              ? t("settings.testOk", { ms: Math.round(state.latencyMs) })
                              : state.detail}
                          </span>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
              <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                <LockKeyhole className="size-3" aria-hidden="true" />
                {t("settings.savedLocally")}
              </p>
            </TabsContent>

            <TabsContent value="modes" className="space-y-3 pt-3">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold">
                  <CloudCog className="size-3.5 text-primary" aria-hidden="true" />
                  {t("settings.modeTitle")}
                </p>
                <p className="text-muted-foreground mt-0.5 text-xs leading-snug">
                  {t("settings.modeHint")}
                </p>
              </div>
              {MODE_ROWS.map(({ key, labelKey, icon: Icon }) => {
                const disabledCloud = key === "stt" && !cloudSttAvailable;
                return (
                  <div key={key} className="glass rounded-xl border p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-sm font-medium">
                        <Icon className="text-muted-foreground size-3.5" aria-hidden="true" />
                        {t(labelKey)}
                      </span>
                      <span className="text-muted-foreground font-mono text-xs uppercase">
                        {modes[key]}
                      </span>
                    </div>
                    <ModeSwitch
                      value={modes[key]}
                      onChange={(mode) => applyMode(key, mode)}
                      disabledCloud={disabledCloud}
                      localLabel={t("mode.local")}
                      cloudLabel={t("mode.cloud")}
                    />
                    {disabledCloud ? (
                      <p className="text-warning/90 mt-2 text-xs leading-snug">
                        {t("settings.cloudNotReady")}
                      </p>
                    ) : null}
                  </div>
                );
              })}
              <div className="border-border/60 bg-background/40 rounded-xl border border-dashed px-3 py-2">
                <p className="flex items-center gap-1.5 text-xs font-medium">
                  <Gauge className="size-3.5 text-primary" aria-hidden="true" />
                  {t("settings.testAllTitle")}
                </p>
                <p className="text-muted-foreground mt-0.5 text-xs leading-snug">
                  {t("settings.testAllHint")}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2 w-full"
                  onClick={() => void runTestAll()}
                  disabled={testingAll}
                >
                  {testingAll ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
                  {testingAll ? t("action.testing") : t("action.testAll")}
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="language" className="space-y-4 pt-3">
              <div className="glass rounded-xl border p-3.5">
                <p className="text-xs font-semibold mb-2">{t("settings.mix.title")}</p>
                <SelectField
                  label={t("settings.language.source")}
                  value={sourceLanguage}
                  onChange={(event) => void handleLanguage("source_language", event.target.value)}
                  hint={t("settings.language.sourceHint")}
                  disabled={saving}
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>{lang.label}</option>
                  ))}
                </SelectField>
                <SelectField
                  label={t("settings.language.target")}
                  value={targetLanguage}
                  onChange={(event) => void handleLanguage("target_language", event.target.value)}
                  hint={t("settings.language.targetHint")}
                  disabled={saving}
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>{lang.label}</option>
                  ))}
                </SelectField>
              </div>

              <div className="glass rounded-xl border p-3.5 space-y-3">
                <p className="text-xs font-semibold">{t("settings.mix.myEars")}</p>
                <MixSlider
                  label={t("settings.mix.translatedVoice")}
                  hint={t("settings.mix.volume")}
                  value={mixMyTranslated}
                  onChange={(value) => {
                    setMixMyTranslated(value);
                    void handleMix("mix_my_translated", value);
                  }}
                  disabled={saving}
                />
                <MixSlider
                  label={t("settings.mix.originalBackground")}
                  hint={t("settings.mix.volume")}
                  value={mixMyOriginal}
                  onChange={(value) => {
                    setMixMyOriginal(value);
                    void handleMix("mix_my_original", value);
                  }}
                  disabled={saving}
                />
              </div>

              <div className="glass rounded-xl border p-3.5 space-y-3">
                <p className="text-xs font-semibold">{t("settings.mix.theirEars")}</p>
                <MixSlider
                  label={t("settings.mix.clonedVoice")}
                  hint={t("settings.mix.volume")}
                  value={mixTheirCloned}
                  onChange={(value) => {
                    setMixTheirCloned(value);
                    void handleMix("mix_their_cloned", value);
                  }}
                  disabled={saving}
                />
                <MixSlider
                  label={t("settings.mix.theirOriginalBackground")}
                  hint={t("settings.mix.volume")}
                  value={mixTheirOriginal}
                  onChange={(value) => {
                    setMixTheirOriginal(value);
                    void handleMix("mix_their_original", value);
                  }}
                  disabled={saving}
                />
              </div>
            </TabsContent>

            <TabsContent value="widget" className="space-y-4 pt-3">
              <div className="glass space-y-3 rounded-xl border p-3.5">
                <p className="text-xs font-semibold">{t("settings.widget.appearance")}</p>
                <div className="space-y-2">
                  <span className="text-sm font-medium">{t("settings.widget.fontSize")}</span>
                  <div
                    role="group"
                    aria-label={t("settings.widget.fontSize")}
                    className="grid grid-cols-3 gap-1.5"
                  >
                    {(["small", "medium", "large"] as const).map((size) => {
                      const active = widgetPrefs.fontSize === size;
                      return (
                        <button
                          key={size}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateWidgetPrefs({ fontSize: size })}
                          className={cn(
                            "rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors",
                            active
                              ? "border-primary/55 bg-primary/15 text-primary"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {t(`settings.widget.${size}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <MixSlider
                  label={t("settings.widget.opacity")}
                  hint={t("settings.widget.opacityHint")}
                  value={widgetPrefs.opacity}
                  min={50}
                  max={100}
                  onChange={(value) => updateWidgetPrefs({ opacity: value })}
                />
              </div>

              <div className="glass space-y-3 rounded-xl border p-3.5">
                <p className="text-xs font-semibold">{t("settings.widget.panels")}</p>
                <SettingRow
                  label={t("settings.widget.showBudget")}
                  description={t("settings.widget.showBudgetHint")}
                  control={
                    <Switch
                      checked={widgetPrefs.showBudget}
                      onCheckedChange={(checked) => updateWidgetPrefs({ showBudget: checked })}
                      aria-label={t("settings.widget.showBudget")}
                    />
                  }
                />
                <SettingRow
                  label={t("settings.widget.showKeyPoints")}
                  description={t("settings.widget.showKeyPointsHint")}
                  control={
                    <Switch
                      checked={widgetPrefs.showKeyPoints}
                      onCheckedChange={(checked) =>
                        updateWidgetPrefs({ showKeyPoints: checked })
                      }
                      aria-label={t("settings.widget.showKeyPoints")}
                    />
                  }
                />
              </div>

              <p className="text-muted-foreground px-1 text-xs leading-snug">
                {t("settings.widget.hint")}
              </p>
            </TabsContent>
          </Tabs>

          {error ? (
            <p
              role="alert"
              className="border-destructive/30 bg-destructive/10 text-destructive rounded-xl border px-3 py-2 text-sm"
            >
              {error}
            </p>
          ) : null}

          <Card className="glass gap-3 border py-3">
            <CardHeader className="px-4">
              <CardTitle className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5">
                  <Gauge className="text-muted-foreground size-3.5" aria-hidden="true" />
                  {t("settings.inventory")}
                </span>
                <Badge variant={registered > 0 ? "success" : "outline"}>
                  {t("settings.registered", { count: registered })}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 px-4">
              {ADAPTER_ROWS.map((row) => {
                const count = inventory[row.key].length;
                return (
                  <div key={row.key} className="flex items-center gap-2 text-sm">
                    <row.icon className="text-muted-foreground size-3.5" aria-hidden="true" />
                    <span className="text-muted-foreground flex-1">{row.label}</span>
                    <span className="font-mono text-xs">{row.target}</span>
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
              <p className="text-muted-foreground/70 border-border/60 border-t pt-2 text-xs leading-snug">
                {t("settings.inventoryNote")}
              </p>
            </CardContent>
          </Card>

          <div className="text-muted-foreground space-y-1 text-xs">
            <p className="flex items-center justify-between gap-2">
              <span>{t("settings.api")}</span>
              <span className="truncate font-mono">{API_BASE_URL}</span>
            </p>
            <p className="flex items-center justify-between gap-2">
              <span>{t("settings.lastCheck")}</span>
              <span className="font-mono">{formatRelative(health.checkedAt?.toISOString())}</span>
            </p>
            <p className="flex items-center justify-between gap-2">
              <span>{t("settings.backend")}</span>
              <span className="font-mono">
                {health.data ? `v${health.data.version} · ${health.data.environment}` : "offline"}
              </span>
            </p>
          </div>
        </div>

        <footer className="border-border/60 text-muted-foreground border-t px-5 py-3 text-xs">
          faster-whisper · local MT · Piper · WASAPI routing — all on CPU.
        </footer>
      </aside>
    </>
  );
}
