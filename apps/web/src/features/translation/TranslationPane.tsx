import {
  ClipboardCheck,
  Eraser,
  Loader2,
  Mic,
  Send,
  Square,
  Timer,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { DevicePicker } from "@/features/audio/DevicePicker";
import { MicMeter } from "@/features/audio/MicMeter";
import { LanguageBar } from "@/features/translation/LanguageBar";
import { LiveTranscript } from "@/features/translation/LiveTranscript";
import { useLiveSession } from "@/hooks/use-live-session";
import { useSpeech } from "@/hooks/use-speech";
import { formatClock } from "@/lib/format";

const PIPELINE = ["Mic / loopback", "VAD", "faster-whisper", "MT", "Piper"];

export function TranslationPane({ onOpenReport }: { onOpenReport?: () => void }) {
  const {
    devices,
    devicesLoading,
    inputs,
    inputDeviceId,
    setInputDeviceId,
    outputDeviceId,
    refreshDevices,
    mix,
    session,
    segments,
    translations,
    recording,
    starting,
    level,
    peak,
    error,
    sourceLanguage,
    targetLanguage,
    setSourceLanguage,
    setTargetLanguage,
    start,
    stop,
    clear,
    addUtterance,
  } = useLiveSession();

  const {
    speak,
    stop: stopSpeech,
    speaking,
    error: speechError,
  } = useSpeech(outputDeviceId, mix.translated);

  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const latestSegment = segments.length > 0 ? segments[segments.length - 1] : null;
  const latestTranslation = latestSegment ? (translations[latestSegment.id] ?? "") : "";

  useEffect(() => {
    if (!recording || !session?.startedAt) return;
    const started = Date.parse(session.startedAt);
    if (Number.isNaN(started)) return;
    const tick = () => setElapsedMs(Math.max(0, Date.now() - started));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [recording, session?.startedAt]);

  useEffect(() => {
    if (!recording) setElapsedMs(0);
  }, [recording]);

  const submitDraft = async () => {
    if (!draft.trim() || submitting) return;
    setSubmitting(true);
    const saved = await addUtterance(draft);
    setSubmitting(false);
    if (saved) {
      setDraft("");
      setNote(null);
    } else {
      setNote("The line could not be saved. Check the API connection.");
    }
  };

  const status = recording
    ? ({ variant: "success", label: "Recording" } as const)
    : starting
      ? ({ variant: "warning", label: "Starting…" } as const)
      : ({ variant: "outline", label: "Ready" } as const);

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            Live translation
            <Badge variant={status.variant} className="gap-1">
              {recording ? <span className="bg-success size-1.5 rounded-full" /> : null}
              {status.label}
            </Badge>
          </h1>
          <p className="text-muted-foreground mt-0.5 text-xs">
            Speech in, translated speech out — all processing stays on this machine.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground border-border/70 bg-card/50 flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-[11px] tabular-nums">
            <Timer className="size-3.5" aria-hidden="true" />
            {formatClock(elapsedMs)}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void (speaking
                ? stopSpeech()
                : speak(latestTranslation, targetLanguage))
            }
            disabled={!latestTranslation}
            aria-label={speaking ? "Stop translated speech" : "Speak the latest translation"}
            title="Synthesize the latest translation with the active voice"
          >
            {speaking ? <VolumeX /> : <Volume2 />}
            {speaking ? "Stop voice" : "Speak"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onOpenReport}
            disabled={!session && segments.length === 0}
            title="Open the bilingual meeting report"
          >
            <ClipboardCheck />
            Report
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={clear}
            disabled={segments.length === 0}
            aria-label="Clear the live transcript"
          >
            <Eraser />
            Clear
          </Button>
          <Button
            size="sm"
            onClick={() => void (recording ? stop() : start())}
            disabled={starting}
            aria-busy={starting}
          >
            {starting ? (
              <Loader2 className="animate-spin" />
            ) : recording ? (
              <Square />
            ) : (
              <Mic />
            )}
            {recording ? "Stop session" : starting ? "Starting…" : "Start session"}
          </Button>
        </div>
      </div>

      <LanguageBar
        source={sourceLanguage}
        target={targetLanguage}
        onSourceChange={setSourceLanguage}
        onTargetChange={setTargetLanguage}
      />

      <div className="border-border/60 bg-card/25 flex flex-wrap items-end gap-4 border-b px-5 py-3">
        <DevicePicker
          label="Input device"
          devices={inputs}
          value={inputDeviceId}
          onChange={setInputDeviceId}
          disabled={recording}
          hint={
            devicesLoading
              ? "Enumerating devices…"
              : (devices?.detail ?? `${inputs.length} browser input devices available`)
          }
        />
        <MicMeter level={level} peak={peak} active={recording} className="min-w-48 flex-1" />
        <Button
          variant="ghost"
          size="sm"
          onClick={refreshDevices}
          disabled={devicesLoading || recording}
          aria-label="Refresh audio devices"
        >
          Refresh devices
        </Button>
      </div>

      {error || speechError ? (
        <p
          role="alert"
          className="border-destructive/30 bg-destructive/10 text-destructive mx-5 mt-3 rounded-md border px-3 py-2 text-[12px]"
        >
          {error ?? speechError}
        </p>
      ) : null}

      <LiveTranscript
        segments={segments}
        translations={translations}
        translating={recording && segments.some((segment) => segment.isFinal)}
        className="min-h-0 flex-1 px-5 pt-3"
      />

      <div className="border-border/60 bg-card/30 border-t px-5 py-4">
        <div className="relative">
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void submitDraft();
              }
            }}
            placeholder="Type or paste an utterance to translate and add it to the meeting…"
            className="min-h-20 resize-none pr-24"
            aria-label="Utterance to translate"
          />
          <div className="absolute right-2 bottom-2 flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void (recording ? stop() : start())}
              disabled={starting}
              aria-label={recording ? "Stop the microphone" : "Start the microphone"}
            >
              {recording ? <Square className="size-4" /> : <Mic className="size-4" />}
            </Button>
            <Button
              size="sm"
              onClick={() => void submitDraft()}
              disabled={!draft.trim() || submitting}
              aria-busy={submitting}
            >
              {submitting ? <Loader2 className="animate-spin" /> : <Send />}
              Translate
            </Button>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-muted-foreground text-[11px]">
            {note ?? "Enter to submit · Shift+Enter for a new line · saved to the current meeting"}
          </p>
          <div className="hidden items-center gap-1 xl:flex">
            {PIPELINE.map((stage, index) => (
              <span key={stage} className="flex items-center gap-1">
                <Badge variant="outline" className="px-1.5 py-0 text-[9px]">
                  {stage}
                </Badge>
                {index < PIPELINE.length - 1 ? (
                  <span className="text-muted-foreground/40 text-[9px]">→</span>
                ) : null}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
