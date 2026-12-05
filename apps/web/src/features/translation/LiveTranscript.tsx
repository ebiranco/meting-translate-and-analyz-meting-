import { Captions } from "lucide-react";
import { useEffect, useRef } from "react";

import type { TranscriptSegmentView } from "@app/shared";

import { Badge } from "@/components/ui/badge";
import { formatClock } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface LiveTranscriptProps {
  segments: TranscriptSegmentView[];
  translations?: Record<string, string>;
  translating?: boolean;
  className?: string;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part.slice(0, 1))
    .join("")
    .toUpperCase();
}

export function LiveTranscript({
  segments,
  translations = {},
  translating = false,
  className,
}: LiveTranscriptProps) {
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !stickToBottomRef.current) return;
    element.scrollTop = element.scrollHeight;
  }, [segments]);

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 72;
  };

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      <div className="flex items-center justify-between gap-3 px-1 pb-2">
        <span className="text-muted-foreground inline-flex items-center gap-1.5 text-[11px]">
          <Captions className="size-3.5" aria-hidden="true" />
          {t("transcript.title")}
        </span>
        {translating ? (
          <Badge variant="outline" className="gap-1.5">
            <span
              className="bg-primary size-1.5 animate-pulse rounded-full"
              aria-hidden="true"
            />
            {t("transcript.translating")}
          </Badge>
        ) : (
          <span className="text-muted-foreground/70 font-mono text-[10px] tabular-nums">
            {segments.length === 1
              ? t("transcript.segmentOne", { count: segments.length })
              : t("transcript.segmentMany", { count: segments.length })}
          </span>
        )}
      </div>

      <div ref={scrollRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        {segments.length === 0 ? (
          <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 px-6 text-center">
            <span className="border-border/70 bg-muted/40 grid size-10 place-items-center rounded-full border border-dashed">
              <Captions className="text-muted-foreground size-4" aria-hidden="true" />
            </span>
            <p className="text-sm font-medium">{t("transcript.captions")}</p>
            <p className="text-muted-foreground max-w-56 text-[11px] leading-snug">
              {t("transcript.empty")}
            </p>
          </div>
        ) : (
          <div className="space-y-4 pb-2">
            {segments.map((segment) => {
              const stamp = formatClock(segment.startMs);
              const avatar = initials(segment.speaker);

              if (!segment.isFinal) {
                return (
                  <article key={segment.id} className="flex gap-3 px-1">
                    <div
                      className="border-primary/40 mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border border-dashed"
                      aria-hidden="true"
                    >
                      <span className="bg-primary size-1.5 animate-pulse rounded-full" />
                    </div>
                    <div className="min-w-0 flex-1" aria-live="polite">
                      <header className="mb-1 flex items-center gap-2">
                        <span className="text-muted-foreground text-xs">{segment.speaker}</span>
                        <span className="text-muted-foreground/60 font-mono text-[10px]">
                          {stamp}
                        </span>
                      </header>
                      <p className="text-muted-foreground text-sm leading-relaxed italic">
                        {segment.text || t("transcript.listening")}
                      </p>
                    </div>
                  </article>
                );
              }

              return (
                <article key={segment.id} className="flex gap-3 px-1">
                  <div className="bg-secondary text-secondary-foreground ring-border mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-[10px] font-semibold ring-1">
                    {avatar}
                  </div>

                  <div className="min-w-0 flex-1">
                    <header className="mb-1 flex items-center gap-2">
                      <span className="text-xs font-medium">{segment.speaker}</span>
                      <Badge variant="outline" className="px-1.5 py-0 text-[9px] uppercase">
                        {segment.language}
                      </Badge>
                      <span className="text-muted-foreground/70 font-mono text-[10px] tabular-nums">
                        {stamp}
                      </span>
                    </header>
                    <p className="text-foreground text-sm leading-relaxed">{segment.text}</p>
                    {translations[segment.id] ? (
                      <p className="border-primary/50 text-muted-foreground mt-1.5 border-s-2 ps-3 text-[13px] leading-relaxed">
                        {translations[segment.id]}
                      </p>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
