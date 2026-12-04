/**
 * Live session state: devices, microphone capture, WebSocket transcript and the
 * current meeting session. One provider owns the single microphone stream so
 * multiple views (live transcript, teleprompter, report) stay in sync.
 */

import {
  API_PATHS,
  apiWebSocketUrl,
  type AudioDevicesResponse,
  type DeviceInfo,
  type SessionView,
  type StreamEvent,
  type TranscriptSegmentView,
} from "@app/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useAudioDevices } from "@/hooks/use-audio-devices";
import { useAudioMix, type AudioMixState } from "@/hooks/use-audio-mix";
import {
  appendSegment,
  createSession,
  endSession as endSessionRequest,
  fetchAudioDevices,
} from "@/lib/api";
import { startPcmCapture, type PcmCapture } from "@/lib/audio-capture";
import { publishWidget } from "@/lib/widget-bus";

export interface LiveSessionState {
  devices: AudioDevicesResponse | null;
  devicesLoading: boolean;
  devicesError: string | null;
  inputs: DeviceInfo[];
  outputs: DeviceInfo[];
  inputDeviceId: string | null;
  setInputDeviceId: (id: string) => void;
  outputDeviceId: string | null;
  setOutputDeviceId: (id: string) => void;
  requestDevicePermission: () => Promise<void>;
  refreshDevices: () => void;
  mix: AudioMixState;

  session: SessionView | null;
  segments: TranscriptSegmentView[];
  translations: Record<string, string>;
  liveText: string;

  recording: boolean;
  starting: boolean;
  level: number;
  peak: number;
  error: string | null;

  sourceLanguage: string;
  targetLanguage: string;
  setSourceLanguage: (language: string) => void;
  setTargetLanguage: (language: string) => void;

  start: () => Promise<void>;
  stop: () => Promise<void>;
  clear: () => void;
  addUtterance: (text: string) => Promise<boolean>;
}

const LiveSessionContext = createContext<LiveSessionState | null>(null);

function toSegment(event: StreamEvent): TranscriptSegmentView | null {
  if (!event.segmentId || !event.text) return null;
  return {
    id: event.segmentId,
    sessionId: "",
    speaker: "unknown",
    language: event.language ?? "auto",
    text: event.text,
    startMs: event.startMs ?? 0,
    endMs: event.endMs ?? 0,
    confidence: event.confidence,
    isFinal: event.type === "final",
    createdAt: new Date().toISOString(),
  };
}

export function LiveSessionProvider({ children }: { children: ReactNode }) {
  const {
    inputs: browserInputs,
    outputs: browserOutputs,
    inputId,
    outputId,
    setInputId,
    setOutputId,
    loading: browserDevicesLoading,
    error: devicesError,
    refresh: refreshBrowserDevices,
    requestPermission,
  } = useAudioDevices();
  const mix = useAudioMix();
  const [devices, setDevices] = useState<AudioDevicesResponse | null>(null);
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [session, setSession] = useState<SessionView | null>(null);
  const [segments, setSegments] = useState<TranscriptSegmentView[]>([]);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [level, setLevel] = useState(0);
  const [peak, setPeak] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sourceLanguage, setSourceLanguage] = useState("auto");
  const [targetLanguage, setTargetLanguage] = useState("en");

  const captureRef = useRef<PcmCapture | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const sessionRef = useRef<SessionView | null>(null);
  const segmentsRef = useRef<TranscriptSegmentView[]>([]);

  const refreshDevices = useCallback(() => {
    setDevicesLoading(true);
    void Promise.allSettled([
      fetchAudioDevices()
        .then((response) => setDevices(response))
        .catch(() => setDevices(null)),
      refreshBrowserDevices(),
    ]).finally(() => setDevicesLoading(false));
  }, [refreshBrowserDevices]);

  useEffect(() => {
    refreshDevices();
  }, [refreshDevices]);

  useEffect(() => {
    segmentsRef.current = segments;
  }, [segments]);

  const applyEvent = useCallback((event: StreamEvent) => {
    if (event.type === "error") {
      setError(event.message ?? "Speech engine error");
      return;
    }
    if (event.type === "ready") {
      setError(null);
      return;
    }
    const segment = toSegment(event);
    if (!segment) return;
    setSegments((previous) => {
      const index = previous.findIndex((item) => item.id === segment.id);
      if (index === -1) {
        return [...previous, segment].sort((a, b) => a.startMs - b.startMs);
      }
      const next = [...previous];
      next[index] = segment;
      return next;
    });
    if (event.type === "final" && event.translation?.text) {
      setTranslations((previous) => ({
        ...previous,
        [segment.id]: event.translation?.text ?? "",
      }));
    }
  }, []);

  const stop = useCallback(async () => {
    captureRef.current?.stop();
    captureRef.current = null;
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket && socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({ type: "stop" }));
      } catch {
        /* already closing */
      }
      socket.close();
    }
    setRecording(false);
    setLevel(0);
    setPeak(0);
    const current = sessionRef.current;
    if (current && current.status === "recording") {
      try {
        const ended = await endSessionRequest(current.id);
        setSession(ended);
        sessionRef.current = ended;
      } catch {
        /* keep the local session on failure */
      }
    }
  }, []);

  const start = useCallback(async () => {
    if (recording || starting) return;
    setStarting(true);
    setError(null);
    setSegments([]);
    setTranslations({});
    try {
      const created = await createSession({
        title: `Meeting ${new Date().toLocaleString()}`,
        sourceLanguage,
        targetLanguage,
      });
      setSession(created);
      sessionRef.current = created;

      const query = new URLSearchParams({
        sessionId: created.id,
        targetLanguage,
      });
      if (sourceLanguage !== "auto") query.set("language", sourceLanguage);

      const socket = new WebSocket(apiWebSocketUrl(`${API_PATHS.sttStream}?${query.toString()}`));
      socket.binaryType = "arraybuffer";
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("Timed out connecting")), 8000);
        socket.onopen = () => {
          window.clearTimeout(timer);
          resolve();
        };
        socket.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error("Could not open the streaming connection"));
        };
      });
      socketRef.current = socket;
      socket.onmessage = (message) => {
        if (typeof message.data !== "string") return;
        try {
          applyEvent(JSON.parse(message.data) as StreamEvent);
        } catch {
          /* ignore malformed frames */
        }
      };
      socket.onclose = () => {
        setRecording(false);
      };

      const capture = await startPcmCapture({
        deviceId: inputId,
        onChunk: (chunk) => {
          const active = socketRef.current;
          if (active && active.readyState === WebSocket.OPEN) {
            active.send(chunk.buffer.slice(0));
          }
        },
        onLevel: (nextLevel, nextPeak) => {
          setLevel(nextLevel);
          setPeak(nextPeak);
        },
      });
      captureRef.current = capture;
      setRecording(true);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not start the session";
      setError(message);
      captureRef.current?.stop();
      captureRef.current = null;
      socketRef.current?.close();
      socketRef.current = null;
      const current = sessionRef.current;
      if (current) {
        try {
          const ended = await endSessionRequest(current.id);
          setSession(ended);
        } catch {
          /* ignore */
        }
      }
    } finally {
      setStarting(false);
    }
  }, [
    applyEvent,
    inputId,
    recording,
    sourceLanguage,
    starting,
    targetLanguage,
  ]);

  const clear = useCallback(() => {
    setSegments([]);
    setTranslations({});
    setError(null);
  }, []);

  const addUtterance = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      try {
        let current = sessionRef.current;
        if (!current) {
          current = await createSession({
            title: `Meeting ${new Date().toLocaleString()}`,
            sourceLanguage,
            targetLanguage,
          });
          setSession(current);
          sessionRef.current = current;
        }

        const previous = segmentsRef.current;
        const startMs = previous.length > 0 ? (previous[previous.length - 1]?.endMs ?? 0) : 0;
        const language = sourceLanguage === "auto" ? "en" : sourceLanguage;
        const pair = await appendSegment(current.id, {
          text: trimmed,
          language,
          speaker: "you",
          startMs,
          endMs: startMs,
        });

        const segment: TranscriptSegmentView = {
          id: pair.segmentId,
          sessionId: current.id,
          speaker: pair.speaker,
          language: pair.sourceLanguage,
          text: pair.sourceText,
          startMs: pair.startMs,
          endMs: pair.endMs,
          confidence: null,
          isFinal: true,
          createdAt: new Date().toISOString(),
        };
        setSegments((existing) => [...existing, segment]);
        if (pair.translatedText) {
          setTranslations((existing) => ({
            ...existing,
            [pair.segmentId]: pair.translatedText,
          }));
        }
        setError(null);
        return true;
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Could not save the utterance");
        return false;
      }
    },
    [sourceLanguage, targetLanguage],
  );

  useEffect(() => {
    return () => {
      captureRef.current?.stop();
      captureRef.current = null;
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, []);

  const liveText = useMemo(
    () =>
      segments
        .filter((segment) => segment.isFinal)
        .map((segment) => segment.text)
        .join(" "),
    [segments],
  );

  // Mirror the latest finished line to the floating widget. The widget has its
  // own window and React tree, so this bus is the only shared state.
  useEffect(() => {
    const lastFinal = [...segments].reverse().find((segment) => segment.isFinal);
    publishWidget({
      liveText: lastFinal?.text ?? "",
      translation: lastFinal ? (translations[lastFinal.id] ?? "") : "",
      sourceLanguage: lastFinal?.language ?? sourceLanguage,
      targetLanguage,
      recording,
    });
  }, [recording, segments, sourceLanguage, targetLanguage, translations]);

  // Browser endpoints drive capture/playback; the WASAPI list stays available
  // for loopback hints and the VoiceMeeter check.
  const inputs = useMemo<DeviceInfo[]>(
    () =>
      browserInputs.map((device) => ({
        id: device.id,
        name: device.label,
        kind: "input",
        channels: 1,
        sampleRate: 16_000,
        isDefault: device.isDefault,
        isLoopback: false,
      })),
    [browserInputs],
  );

  const outputs = useMemo<DeviceInfo[]>(
    () =>
      browserOutputs.map((device) => ({
        id: device.id,
        name: device.label,
        kind: "output",
        channels: 2,
        sampleRate: 48_000,
        isDefault: device.isDefault,
        isLoopback: false,
      })),
    [browserOutputs],
  );

  const value = useMemo<LiveSessionState>(
    () => ({
      devices,
      devicesLoading: devicesLoading || browserDevicesLoading,
      devicesError,
      inputs,
      outputs,
      inputDeviceId: inputId,
      setInputDeviceId: setInputId,
      outputDeviceId: outputId,
      setOutputDeviceId: setOutputId,
      requestDevicePermission: requestPermission,
      refreshDevices,
      mix,
      session,
      segments,
      translations,
      liveText,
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
    }),
    [
      addUtterance,
      browserDevicesLoading,
      clear,
      devices,
      devicesError,
      devicesLoading,
      error,
      inputId,
      inputs,
      level,
      liveText,
      mix,
      outputId,
      outputs,
      peak,
      recording,
      refreshDevices,
      requestPermission,
      segments,
      session,
      setInputId,
      setOutputId,
      sourceLanguage,
      start,
      starting,
      stop,
      targetLanguage,
      translations,
    ],
  );

  return <LiveSessionContext.Provider value={value}>{children}</LiveSessionContext.Provider>;
}

export function useLiveSession(): LiveSessionState {
  const context = useContext(LiveSessionContext);
  if (!context) {
    throw new Error("useLiveSession must be used inside <LiveSessionProvider>");
  }
  return context;
}
