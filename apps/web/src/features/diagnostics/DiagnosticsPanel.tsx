import {
  AudioLines,
  CheckCircle2,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  Square,
  Stethoscope,
  TriangleAlert,
  Volume2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { DiagnosticsStatus, SttTestResponse } from "@app/shared";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { LevelMeter } from "@/features/audio/LevelMeter";
import { VoiceMeeterCheck } from "@/features/audio/VoiceMeeterCheck";
import { useLiveSession } from "@/hooks/use-live-session";
import {
  fetchDiagnosticsStatus,
  synthesizeSpeech,
  transcribeDiagnosticAudio,
} from "@/lib/api";
import { startPcmRecording, type PcmRecording } from "@/lib/audio-capture";
import { playPcm16, type PlaybackHandle } from "@/lib/audio-playback";
import { useI18n } from "@/lib/i18n";

type RecordingKind = "mic" | "stt";

const MIC_TEST_MS = 3000;
const STT_TEST_MS = 6000;

function seconds(ms: number): string {
  return (ms / 1000).toFixed(1);
}

function StatusTile({
  label,
  available,
  detail,
}: {
  label: string;
  available: boolean;
  detail: string;
}) {
  return (
    <div className="border-border/60 bg-card/40 flex items-start gap-2 rounded-md border px-3 py-2.5">
      {available ? (
        <CheckCircle2 className="text-success mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <TriangleAlert className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      )}
      <div className="min-w-0">
        <p className="text-[11px] font-medium">{label}</p>
        <p className="text-muted-foreground truncate text-[10px]" title={detail}>
          {detail}
        </p>
      </div>
    </div>
  );
}

/**
 * Standalone diagnostics: microphone playback, STT transcription and TTS
 * synthesis all run without creating a meeting session.
 */
export function DiagnosticsPanel() {
  const { t } = useI18n();
  const {
    inputs,
    outputs,
    inputDeviceId,
    outputDeviceId,
    mix,
    sourceLanguage,
    requestDevicePermission,
  } = useLiveSession();

  const [status, setStatus] = useState<DiagnosticsStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const [recordingKind, setRecordingKind] = useState<RecordingKind | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [micPlaying, setMicPlaying] = useState(false);
  const [micNote, setMicNote] = useState<string | null>(null);
  const [sttBusy, setSttBusy] = useState(false);
  const [sttResult, setSttResult] = useState<SttTestResponse | null>(null);
  const [ttsBusy, setTtsBusy] = useState(false);
  const [ttsPlaying, setTtsPlaying] = useState(false);
  const [ttsText, setTtsText] = useState(
    "Hello, this is VoxLink. The synthesized voice is working.",
  );
  const [ttsNote, setTtsNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recordingRef = useRef<PcmRecording | null>(null);
  const recordingKindRef = useRef<RecordingKind | null>(null);
  const tickRef = useRef<number | null>(null);
  const autoStopRef = useRef<number | null>(null);
  const playbackRef = useRef<PlaybackHandle | null>(null);

  const inputName =
    inputs.find((device) => device.id === inputDeviceId)?.name ?? "System default microphone";
  const outputName =
    outputs.find((device) => device.id === outputDeviceId)?.name ?? "System default output";

  const clearTimers = useCallback(() => {
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
  }, []);

  const stopPlayback = useCallback(() => {
    playbackRef.current?.stop();
    playbackRef.current = null;
    setMicPlaying(false);
    setTtsPlaying(false);
    setLevel(0);
  }, []);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      setStatus(await fetchDiagnosticsStatus());
    } catch (caught) {
      setStatusError(caught instanceof Error ? caught.message : "Could not read diagnostics.");
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    return () => {
      clearTimers();
      recordingRef.current?.cancel();
      recordingRef.current = null;
      playbackRef.current?.stop();
      playbackRef.current = null;
    };
  }, [clearTimers]);

  const finishRecording = useCallback(async () => {
    const recording = recordingRef.current;
    const kind = recordingKindRef.current;
    if (!recording || !kind) return;

    recordingRef.current = null;
    recordingKindRef.current = null;
    clearTimers();
    setRecordingKind(null);
    setLevel(0);

    const result = await recording.stop();
    setElapsedMs(result.durationMs);
    if (result.samples.length === 0) {
      setError("No audio was captured. Check the input device and microphone permission.");
      return;
    }
    setError(null);

    if (kind === "mic") {
      stopPlayback();
      setMicNote(null);
      try {
        const playback = await playPcm16(result.samples, result.sampleRate, {
          deviceId: outputDeviceId,
          volume: mix.translated,
          onLevel: setLevel,
          onEnded: () => {
            playbackRef.current = null;
            setMicPlaying(false);
            setLevel(0);
          },
        });
        playbackRef.current = playback;
        setMicPlaying(true);
        setMicNote(
          playback.deviceApplied
            ? `Recorded ${seconds(result.durationMs)} s; playing back through ${outputName}.`
            : `Recorded ${seconds(result.durationMs)} s; the browser blocked sink selection and used the default output.`,
        );
      } catch (caught) {
        setMicPlaying(false);
        setError(caught instanceof Error ? caught.message : "Could not play the recording.");
      }
      return;
    }

    setSttBusy(true);
    setSttResult(null);
    try {
      const response = await transcribeDiagnosticAudio(
        result.samples,
        result.sampleRate,
        sourceLanguage,
      );
      setSttResult(response);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The STT test failed.");
    } finally {
      setSttBusy(false);
    }
  }, [
    clearTimers,
    mix.translated,
    outputDeviceId,
    outputName,
    sourceLanguage,
    stopPlayback,
  ]);

  const beginRecording = useCallback(
    async (kind: RecordingKind) => {
      if (recordingRef.current || sttBusy) return;
      stopPlayback();
      setError(null);
      if (kind === "stt") setSttResult(null);
      if (kind === "mic") setMicNote(null);

      try {
        const recording = await startPcmRecording({
          deviceId: inputDeviceId,
          targetRate: 16_000,
          onLevel: (nextLevel) => setLevel(nextLevel),
        });
        recordingRef.current = recording;
        recordingKindRef.current = kind;
        setRecordingKind(kind);
        setElapsedMs(0);

        const startedAt = performance.now();
        tickRef.current = window.setInterval(() => {
          setElapsedMs(performance.now() - startedAt);
        }, 100);
        autoStopRef.current = window.setTimeout(
          () => void finishRecording(),
          kind === "mic" ? MIC_TEST_MS : STT_TEST_MS,
        );
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Could not open the microphone.");
      }
    },
    [finishRecording, inputDeviceId, sttBusy, stopPlayback],
  );

  const toggleRecording = useCallback(
    (kind: RecordingKind) => {
      if (recordingKindRef.current === kind) {
        void finishRecording();
      } else {
        void beginRecording(kind);
      }
    },
    [beginRecording, finishRecording],
  );

  const runTtsTest = useCallback(async () => {
    const text = ttsText.trim();
    if (!text || ttsBusy) return;
    stopPlayback();
    setTtsBusy(true);
    setTtsNote(null);
    setError(null);
    try {
      const { pcm, sampleRate } = await synthesizeSpeech({
        text,
        language: sourceLanguage === "auto" ? "en" : sourceLanguage,
        sampleRate: 22_050,
      });
      const samples = new Int16Array(pcm);
      if (samples.length === 0) throw new Error("The voice engine returned no audio.");
      const playback = await playPcm16(samples, sampleRate, {
        deviceId: outputDeviceId,
        volume: mix.translated,
        onLevel: setLevel,
        onEnded: () => {
          playbackRef.current = null;
          setTtsPlaying(false);
          setLevel(0);
        },
      });
      playbackRef.current = playback;
      setTtsPlaying(true);
      setTtsNote(
        playback.deviceApplied
          ? `Playing ${seconds(playback.durationMs)} s at ${sampleRate} Hz through ${outputName}.`
          : "Played on the default output because the browser blocked sink selection.",
      );
    } catch (caught) {
      setTtsPlaying(false);
      setError(caught instanceof Error ? caught.message : "The TTS test failed.");
    } finally {
      setTtsBusy(false);
    }
  }, [
    mix.translated,
    outputDeviceId,
    outputName,
    sourceLanguage,
    stopPlayback,
    ttsBusy,
    ttsText,
  ]);

  const deviceSummary = useMemo(
    () => `${inputName} → ${outputName}`,
    [inputName, outputName],
  );

  const recordingLabel =
    recordingKind === "mic"
      ? `Recording… ${seconds(elapsedMs)} s / 3.0 s`
      : recordingKind === "stt"
        ? `Recording… ${seconds(elapsedMs)} s / 6.0 s`
        : null;

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <Stethoscope className="size-4" aria-hidden="true" />
            {t("diag.title")}
            <Badge variant={status?.sttAvailable || status?.ttsAvailable ? "success" : "outline"}>
              Pre-flight
            </Badge>
          </h1>
          <p className="text-muted-foreground mt-0.5 text-xs">
            {t("diag.subtitle")}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadStatus()} disabled={statusLoading}>
          {statusLoading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          Refresh status
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <StatusTile
            label="Speech-to-text"
            available={status?.sttAvailable ?? false}
            detail={
              status?.sttAvailable
                ? `${status.sttAdapter} · ${status.sttLoaded ? "loaded" : "lazy load"}`
                : (statusError ?? "not registered")
            }
          />
          <StatusTile
            label="Voice output"
            available={status?.ttsAvailable ?? false}
            detail={
              status?.ttsAvailable
                ? `${status.ttsAdapter} · ${status.ttsLoaded ? "loaded" : "lazy load"}`
                : (statusError ?? "not registered")
            }
          />
          <StatusTile
            label="Audio router"
            available={status?.audioAvailable ?? false}
            detail={status?.audioAvailable ? "WASAPI endpoints available" : "unavailable"}
          />
          <StatusTile
            label="Devices"
            available={inputs.length > 0 && outputs.length > 0}
            detail={deviceSummary}
          />
        </div>

        {inputs.length === 0 ? (
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => void requestDevicePermission()}
          >
            Enable microphone access & device labels
          </Button>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="border-destructive/30 bg-destructive/10 text-destructive rounded-md border px-3 py-2 text-[11px]"
          >
            {error}
          </p>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="gap-3 py-4">
            <CardHeader className="px-4">
              <CardTitle className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5">
                  <Mic className="text-muted-foreground size-3.5" aria-hidden="true" />
                  1 · Microphone test
                </span>
                <Badge variant="outline">3 seconds</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 px-4">
              <p className="text-muted-foreground text-[11px] leading-snug">
                Records {inputName} for three seconds, then plays it back through {outputName}.
              </p>
              <Button
                variant={recordingKind === "mic" ? "destructive" : "outline"}
                size="sm"
                className="w-full"
                onClick={() => toggleRecording("mic")}
                disabled={micPlaying || (recordingKind !== null && recordingKind !== "mic")}
              >
                {recordingKind === "mic" ? <Square /> : <Mic />}
                {recordingKind === "mic" ? "Stop & play" : "Record 3 seconds"}
              </Button>
              {recordingLabel ? (
                <p className="text-muted-foreground font-mono text-[10px]">{recordingLabel}</p>
              ) : null}
              <LevelMeter
                level={level}
                label="Mic / playback"
                active={recordingKind === "mic" || micPlaying}
                idleLabel="Idle"
              />
              {micNote ? <p className="text-muted-foreground text-[11px]">{micNote}</p> : null}
            </CardContent>
          </Card>

          <Card className="gap-3 py-4">
            <CardHeader className="px-4">
              <CardTitle className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5">
                  <AudioLines className="text-muted-foreground size-3.5" aria-hidden="true" />
                  2 · STT test
                </span>
                <Badge variant="outline">≤ 6 seconds</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 px-4">
              <p className="text-muted-foreground text-[11px] leading-snug">
                Record a short phrase and send the PCM16 buffer to the active STT adapter. No
                session or database row is created.
              </p>
              <Button
                variant={recordingKind === "stt" ? "destructive" : "outline"}
                size="sm"
                className="w-full"
                onClick={() => toggleRecording("stt")}
                disabled={sttBusy || (recordingKind !== null && recordingKind !== "stt")}
                aria-busy={sttBusy}
              >
                {sttBusy ? <Loader2 className="animate-spin" /> : recordingKind === "stt" ? <Square /> : <Mic />}
                {sttBusy
                  ? "Transcribing…"
                  : recordingKind === "stt"
                    ? "Stop & transcribe"
                    : "Record & transcribe"}
              </Button>
              {recordingLabel ? (
                <p className="text-muted-foreground font-mono text-[10px]">{recordingLabel}</p>
              ) : null}
              {sttResult ? (
                <div className="border-border/60 bg-background/40 space-y-1.5 rounded-md border px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">{sttResult.language}</Badge>
                    <span className="text-muted-foreground font-mono text-[10px]">
                      {sttResult.adapter} · {sttResult.durationMs} ms · {sttResult.latencyMs} ms
                    </span>
                  </div>
                  <p className="text-[12px] leading-snug">
                    {sttResult.text || sttResult.detail || "No speech recognized."}
                  </p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card className="gap-3 py-4 lg:col-span-2">
            <CardHeader className="px-4">
              <CardTitle className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5">
                  <Volume2 className="text-muted-foreground size-3.5" aria-hidden="true" />
                  3 · TTS test
                </span>
                <Badge variant="outline">Piper / cloud</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 px-4">
              <Textarea
                value={ttsText}
                onChange={(event) => setTtsText(event.target.value)}
                className="min-h-16 resize-none"
                aria-label="Text to synthesize"
                placeholder="Type a sentence to synthesize…"
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={ttsPlaying ? "destructive" : "outline"}
                  size="sm"
                  onClick={() => void (ttsPlaying ? stopPlayback() : runTtsTest())}
                  disabled={ttsBusy || (!ttsPlaying && !ttsText.trim())}
                  aria-busy={ttsBusy}
                >
                  {ttsBusy ? (
                    <Loader2 className="animate-spin" />
                  ) : ttsPlaying ? (
                    <Square />
                  ) : (
                    <Play />
                  )}
                  {ttsBusy ? "Synthesizing…" : ttsPlaying ? "Stop voice" : "Synthesize & play"}
                </Button>
                <span className="text-muted-foreground text-[11px]">
                  Output: {outputName} · volume {Math.round(mix.translated * 100)}%
                </span>
              </div>
              <LevelMeter level={level} label="Voice output" active={ttsPlaying} idleLabel="Idle" />
              {ttsNote ? <p className="text-muted-foreground text-[11px]">{ttsNote}</p> : null}
            </CardContent>
          </Card>
        </div>

        <VoiceMeeterCheck />
      </div>
    </section>
  );
}
