/**
 * Browser audio devices with persisted input/output selection.
 *
 * `enumerateDevices()` is cheap and can be re-run on every `devicechange`
 * event. Device labels stay blank until the user grants microphone access, so
 * `requestPermission()` exposes an explicit "enable devices" action.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import {
  DEVICE_STORAGE_KEYS,
  enumerateBrowserAudioDevices,
  readStoredDeviceId,
  reconcileDeviceId,
  requestMicrophonePermission,
  storeDeviceId,
  type BrowserAudioDevice,
} from "@/lib/audio-devices";

export interface AudioDevicesState {
  inputs: BrowserAudioDevice[];
  outputs: BrowserAudioDevice[];
  inputId: string | null;
  outputId: string | null;
  loading: boolean;
  error: string | null;
  setInputId: (id: string) => void;
  setOutputId: (id: string) => void;
  refresh: () => Promise<void>;
  requestPermission: () => Promise<void>;
}

export function useAudioDevices(): AudioDevicesState {
  const [inputs, setInputs] = useState<BrowserAudioDevice[]>([]);
  const [outputs, setOutputs] = useState<BrowserAudioDevice[]>([]);
  const [inputId, setInputIdState] = useState<string | null>(() =>
    readStoredDeviceId(DEVICE_STORAGE_KEYS.input),
  );
  const [outputId, setOutputIdState] = useState<string | null>(() =>
    readStoredDeviceId(DEVICE_STORAGE_KEYS.output),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef(inputId);
  const outputRef = useRef(outputId);

  useEffect(() => {
    inputRef.current = inputId;
  }, [inputId]);

  useEffect(() => {
    outputRef.current = outputId;
  }, [outputId]);

  const applyDevices = useCallback(
    (nextInputs: BrowserAudioDevice[], nextOutputs: BrowserAudioDevice[]) => {
      setInputs(nextInputs);
      setOutputs(nextOutputs);
      setInputIdState((current) =>
        reconcileDeviceId(
          current ?? inputRef.current,
          readStoredDeviceId(DEVICE_STORAGE_KEYS.input),
          nextInputs,
        ),
      );
      setOutputIdState((current) =>
        reconcileDeviceId(
          current ?? outputRef.current,
          readStoredDeviceId(DEVICE_STORAGE_KEYS.output),
          nextOutputs,
        ),
      );
    },
    [],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const devices = await enumerateBrowserAudioDevices();
      applyDevices(devices.inputs, devices.outputs);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not list audio devices.");
    } finally {
      setLoading(false);
    }
  }, [applyDevices]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.addEventListener) return;
    const onChange = () => void refresh();
    media.addEventListener("devicechange", onChange);
    return () => media.removeEventListener("devicechange", onChange);
  }, [refresh]);

  const setInputId = useCallback((id: string) => {
    setInputIdState(id);
    storeDeviceId(DEVICE_STORAGE_KEYS.input, id);
  }, []);

  const setOutputId = useCallback((id: string) => {
    setOutputIdState(id);
    storeDeviceId(DEVICE_STORAGE_KEYS.output, id);
  }, []);

  const requestPermission = useCallback(async () => {
    setError(null);
    try {
      await requestMicrophonePermission();
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Microphone permission was denied.");
    }
  }, [refresh]);

  return {
    inputs,
    outputs,
    inputId,
    outputId,
    loading,
    error,
    setInputId,
    setOutputId,
    refresh,
    requestPermission,
  };
}
