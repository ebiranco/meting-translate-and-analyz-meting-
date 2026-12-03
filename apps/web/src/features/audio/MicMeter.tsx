import { Mic, MicOff } from "lucide-react";

import { cn } from "@/lib/utils";

const BAR_COUNT = 16;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function toDecibels(level: number): number {
  if (level <= 0.001) return -60;
  return Math.max(-60, Math.round(20 * Math.log10(level)));
}

interface MicMeterProps {
  level: number;
  peak?: number;
  active?: boolean;
  className?: string;
}

/** A 16-bar level meter with a peak marker and a dBFS readout. */
export function MicMeter({ level, peak = level, active = true, className }: MicMeterProps) {
  const clampedLevel = clamp01(level);
  const clampedPeak = clamp01(peak);
  const decibels = toDecibels(clampedLevel);
  const filledBars = active ? Math.min(BAR_COUNT, Math.ceil(clampedLevel * BAR_COUNT)) : 0;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground inline-flex items-center gap-1.5 text-[10px] font-medium tracking-wide uppercase">
          {active ? (
            <Mic className="size-3" aria-hidden="true" />
          ) : (
            <MicOff className="size-3" aria-hidden="true" />
          )}
          Input
        </span>
        <span className="text-muted-foreground font-mono text-[10px] tabular-nums">
          {active ? `${decibels} dB` : "Mic idle"}
        </span>
      </div>

      <div
        role="meter"
        aria-label="Microphone level"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clampedLevel * 100)}
        aria-valuetext={active ? `${decibels} decibels` : "Mic idle"}
        className={cn("relative flex h-8 items-end gap-[3px]", !active && "opacity-50")}
      >
        {Array.from({ length: BAR_COUNT }, (_, index) => {
          const height = 30 + (index / (BAR_COUNT - 1)) * 70;
          const tone =
            index >= 14 ? "bg-destructive" : index >= 11 ? "bg-warning" : "bg-primary";

          return (
            <span
              key={index}
              aria-hidden="true"
              className={cn(
                "flex-1 rounded-sm transition-colors duration-75",
                index < filledBars ? tone : "bg-muted-foreground/20",
              )}
              style={{ height: `${height.toFixed(1)}%` }}
            />
          );
        })}

        {active && clampedPeak > 0 ? (
          <span
            aria-hidden="true"
            className="bg-foreground/50 absolute inset-y-0 w-px"
            style={{ left: `calc(${clampedPeak * 100}% - 0.5px)` }}
          />
        ) : null}
      </div>
    </div>
  );
}
