import { cn } from "@/lib/utils";

type Tone = "ok" | "warn" | "error" | "pending";

const toneStyles: Record<Tone, string> = {
  ok: "border-success/30 bg-success/10 text-success",
  warn: "border-warning/30 bg-warning/10 text-warning",
  error: "border-destructive/30 bg-destructive/10 text-destructive",
  pending: "border-border bg-muted/60 text-muted-foreground",
};

const dotStyles: Record<Tone, string> = {
  ok: "bg-success",
  warn: "bg-warning",
  error: "bg-destructive",
  pending: "bg-muted-foreground animate-pulse",
};

interface StatusPillProps {
  tone: Tone;
  label: string;
  detail?: string;
}

export function StatusPill({ tone, label, detail }: StatusPillProps) {
  return (
    <span
      title={detail}
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-medium",
        toneStyles[tone],
      )}
    >
      <span className={cn("size-1.5 rounded-full", dotStyles[tone])} />
      {label}
    </span>
  );
}
