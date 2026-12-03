import { Loader2, Play, RefreshCw, Square, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DevicePicker } from "@/features/audio/DevicePicker";
import { LevelMeter } from "@/features/audio/LevelMeter";
import { VoiceMeeterCheck } from "@/features/audio/VoiceMeeterCheck";
import { useLiveSession } from "@/hooks/use-live-session";
import {
  buildMixPreview,
  buildTestTone,
  playPcm16,
  TEST_TONE_SAMPLE_RATE,
  type PlaybackHandle,
} from "@/lib/audio-playback";

function percent(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 100);
}

/**
 * Audio Devices section: browser input/output pickers, a routing test tone,
 * the Original/Translated mix with a live output meter, and the VoiceMeeter
 * check. Everything here works without an active meeting.
 */
export function AudioDevicesPanel() {
  const {
    inputs,
    outputs,
    inputDeviceId,
    setInputDeviceId,
    outputDeviceId,
    setOutputDeviceId,
    devicesLoading,
    devicesError,
    requestDevicePermission,
    refreshDevices,
    mix,
  } = useLiveSession();

  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [toneLevel, setToneLevel] = useState(0);
  const [mixLevel, setMixLevel] = useState(0);
  const playbackRef = useRef<PlaybackHandle | null>(null);

  useEffect(() => {
    return () => {
      playbackRef.current?.stop();
      playbackRef.current = null;
    };
  }, []);

  const stopPlayback = useCallback(() => {
    playbackRef.current?.stop();
    playbackRef.current = null;
    setTesting(false);
    setPreviewing(false);
    setToneLevel(0);
    setMixLevel(0);
  }, []);

  const outputName =
    outputs.find((device) => device.id === outputDeviceId)?.name ?? "System default output";
  const inputName =
    inputs.find((device) => device.id === inputDeviceId)?.name ?? "System default microphone";

  const testAudio = useCallback(async () => {
    if (testing) {
      stopPlayback();
      return;
    }
    stopPlayback();
    setError(null);
    setNote(null);
    try {
      const playback = await playPcm16(buildTestTone(), TEST_TONE_SAMPLE_RATE, {
        deviceId: outputDeviceId,
        volume: 1,
        onLevel: setToneLevel,
        onEnded: () => {
          playbackRef.current = null;
          setTesting(false);
          setToneLevel(0);
        },
      });
      playbackRef.current = playback;
      setTesting(true);
      setNote(
        playback.deviceApplied
          ? `Test tone playing through ${outputName}.`
          : `The browser blocked sink selection; the tone played on the default device instead of ${outputName}.`,
      );
    } catch (caught) {
      setTesting(false);
      setError(caught instanceof Error ? caught.message : "Could not play the test tone.");
    }
  }, [outputDeviceId, outputName, stopPlayback, testing]);

  const previewMix = useCallback(async () => {
    if (previewing) {
      stopPlayback();
      return;
    }
    stopPlayback();
    setError(null);
    setNote(null);
    try {
      const preview = buildMixPreview(mix.original, mix.translated);
      const playback = await playPcm16(preview.samples, preview.sampleRate, {
        deviceId: outputDeviceId,
        volume: 1,
        onLevel: setMixLevel,
        onEnded: () => {
          playbackRef.current = null;
          setPreviewing(false);
          setMixLevel(0);
        },
      });
      playbackRef.current = playback;
      setPreviewing(true);
      setNote(
        `Previewing ${percent(mix.original)}% original / ${percent(mix.translated)}% translated through ${outputName}.`,
      );
    } catch (caught) {
      setPreviewing(false);
      setError(caught instanceof Error ? caught.message : "Could not preview the mix.");
    }
  }, [mix.original, mix.translated, outputDeviceId, outputName, previewing, stopPlayback]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[12px] font-medium">Audio devices</p>
          <p className="text-muted-foreground text-[11px]">
            Saved in this browser; used by the live session and every test.
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={refreshDevices}
          disabled={devicesLoading}
          aria-label="Refresh audio devices"
        >
          {devicesLoading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          Refresh
        </Button>
      </div>

      <DevicePicker
        label="Input device (microphone)"
        devices={inputs}
        value={inputDeviceId}
        onChange={setInputDeviceId}
        hint={
          inputs.length > 0
            ? `Capturing from ${inputName}`
            : "No browser microphones found. Enable access below."
        }
      />
      <DevicePicker
        label="Output device (headphones / AirPods)"
        devices={outputs}
        value={outputDeviceId}
        onChange={setOutputDeviceId}
        hint={
          outputs.length > 0
            ? `Playback routed to ${outputName}`
            : "No browser outputs found; the system default will be used."
        }
      />

      {inputs.length === 0 || devicesError ? (
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={() => void requestDevicePermission()}
        >
          Enable microphone access & labels
        </Button>
      ) : null}

      {devicesError ? (
        <p role="alert" className="text-destructive text-[11px]">
          {devicesError}
        </p>
      ) : null}

      <div className="border-border/60 bg-background/40 space-y-3 rounded-md border px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[12px] font-medium">Routing test</p>
            <p className="text-muted-foreground text-[11px]">
              A short two-note chime through the selected output.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void testAudio()} aria-busy={testing}>
            {testing ? <Square /> : <Play />}
            {testing ? "Stop" : "Test audio"}
          </Button>
        </div>
        <LevelMeter
          level={toneLevel}
          label="Test output"
          active={testing}
          idleLabel="Not playing"
        />
      </div>

      <div className="border-border/60 bg-background/40 space-y-3 rounded-md border px-3 py-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="flex items-center gap-1.5 text-[12px] font-medium">
              <Volume2 className="text-muted-foreground size-3.5" aria-hidden="true" />
              Audio mix
            </p>
            <p className="text-muted-foreground text-[11px]">
              Original background bed vs. translated foreground.
            </p>
          </div>
          <Badge variant="outline">{percent(mix.translated)}% voice</Badge>
        </div>

        <label className="block space-y-1.5">
          <span className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground">Original audio</span>
            <span className="font-mono tabular-nums">{percent(mix.original)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={percent(mix.original)}
            onChange={(event) => mix.setOriginal(Number(event.target.value) / 100)}
            className="accent-primary w-full"
            aria-label="Original audio volume"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground">Translated audio</span>
            <span className="font-mono tabular-nums">{percent(mix.translated)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={percent(mix.translated)}
            onChange={(event) => mix.setTranslated(Number(event.target.value) / 100)}
            className="accent-primary w-full"
            aria-label="Translated audio volume"
          />
        </label>

        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={() => void previewMix()}
          aria-busy={previewing}
        >
          {previewing ? <Square /> : <Play />}
          {previewing ? "Stop preview" : "Preview mix"}
        </Button>
        <LevelMeter
          level={mixLevel}
          label="Mix output"
          active={previewing}
          idleLabel="Preview idle"
        />
      </div>

      <VoiceMeeterCheck />

      {note ? (
        <p className="text-muted-foreground border-border/60 bg-card/40 rounded-md border px-3 py-2 text-[11px] leading-snug">
          {note}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="border-destructive/30 bg-destructive/10 text-destructive rounded-md border px-3 py-2 text-[11px]"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
