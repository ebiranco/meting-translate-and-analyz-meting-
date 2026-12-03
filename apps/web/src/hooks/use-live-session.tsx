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

import {
  appendSegment,
  createSession,
  endSession as endSessionRequest,
  fetchAudioDevices,
} from "@/lib/api";
import { startPcmCapture, type PcmCapture } from "@/lib/audio-capture";

export interface LiveSessionState {
  devices: AudioDevicesResponse | null;
  devicesLoading: boolean;
  inputDeviceId: string | null;
  setInputDeviceId: (id: string) => void;
  refreshDevices: () => void;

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

async function fallbackDevices(): Promise<AudioDevicesResponse> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs = devices
      .filter((device) => device.kind === "audioinput")
      .map<DeviceInfo>((device, index) => ({
        id: device.deviceId || `input-${index}`,
        name: device.label || `Microphone ${index + 1}`,
        kind: "input",
        channels: 1,
        sampleRate: 16_000,
        isDefault: device.deviceId === "default" || index === 0,
        isLoopback: false,
      }));
    return {
      inputs,
      outputs: [],
      loopback: [],
      available: inputs.length > 0,
      detail: inputs.length > 0 ? "Browser devices" : "No browser audio devices found.",
    };
  } catch {
    return {
      inputs: [],
      outputs: [],
      loopback: [],
      available: false,
      detail: "Device enumeration is unavailable.",
    };
  }
}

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
  const [devices, setDevices] = useState<AudioDevicesResponse | null>(null);
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [inputDeviceId, setInputDeviceId] = useState<string | null>(null);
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
    void fetchAudioDevices()
      .then((response) => {
        if (response.available) {
          setDevices(response);
          setInputDeviceId(
            (current) =>
              current ??
              response.inputs.find((device) => device.isDefault)?.id ??
              response.inputs[0]?.id ??
              null,
          );
        } else {
          return fallbackDevices().then((fallback) => {
            setDevices(fallback);
            setInputDeviceId(
              (current) => current ?? fallback.inputs.find((d) => d.isDefault)?.id ?? null,
            );
          });
        }
      })
      .catch(() => {
        void fallbackDevices().then(setDevices);
      })
      .finally(() => setDevicesLoading(false));
  }, []);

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
        deviceId: inputDeviceId,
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
    inputDeviceId,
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

  const value = useMemo<LiveSessionState>(
    () => ({
      devices,
      devicesLoading,
      inputDeviceId,
      setInputDeviceId,
      refreshDevices,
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
      clear,
      devices,
      devicesLoading,
      error,
      inputDeviceId,
      level,
      liveText,
      peak,
      recording,
      refreshDevices,
      segments,
      session,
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
