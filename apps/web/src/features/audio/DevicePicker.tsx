import type { DeviceInfo } from "@app/shared";

import { SelectField } from "@/components/ui/select-field";

interface DevicePickerProps {
  label: string;
  devices: DeviceInfo[];
  value: string | null;
  onChange: (id: string) => void;
  disabled?: boolean;
  hint?: string;
}

function deviceSuffix(device: DeviceInfo): string {
  const parts: string[] = [];
  if (device.isDefault) parts.push("(default)");
  if (device.isLoopback) parts.push("· loopback");
  return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

/** Native device select fed by the AudioRouter adapter inventory. */
export function DevicePicker({
  label,
  devices,
  value,
  onChange,
  disabled = false,
  hint,
}: DevicePickerProps) {
  const isEmpty = devices.length === 0;

  return (
    <SelectField
      label={label}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled || isEmpty}
      hint={hint}
    >
      {isEmpty ? <option value="">No devices found</option> : null}
      {!isEmpty && value === null ? (
        <option value="" disabled>
          Select a device…
        </option>
      ) : null}
      {devices.map((device) => (
        <option key={device.id} value={device.id}>
          {device.name}
          {deviceSuffix(device)}
        </option>
      ))}
    </SelectField>
  );
}
