import { ClipboardCheck, Mic, Send, Square, Timer } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LanguageBar } from "@/features/translation/LanguageBar";
import { TranscriptList } from "@/features/translation/TranscriptList";

const PIPELINE = ["Mic / loopback", "VAD", "faster-whisper", "MT", "Piper"];

export function TranslationPane() {
  const [source, setSource] = useState("auto");
  const [target, setTarget] = useState("en");
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [recording] = useState(false);

  const submitDraft = () => {
    if (!draft.trim()) return;
    setDraft("");
    setNote("Preview only — translation requests are wired up in Phase 2.");
  };

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <div>
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            Live translation
            <Badge variant="success" className="gap-1">
              <span className="bg-success size-1.5 rounded-full" />
              Ready
            </Badge>
          </h1>
          <p className="text-muted-foreground mt-0.5 text-xs">
            Speech in, translated speech out — all processing stays on this machine.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-muted-foreground border-border/70 bg-card/50 hidden items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-[11px] sm:flex">
            <Timer className="size-3.5" aria-hidden="true" />
            00:00
          </span>
          <Button variant="outline" size="sm" disabled title="Session storage lands in Phase 2">
            <ClipboardCheck />
            Summary
          </Button>
          <Button size="sm" disabled title="Audio capture lands in Phase 2">
            {recording ? <Square /> : <Mic />}
            {recording ? "Stop" : "Start session"}
          </Button>
        </div>
      </div>

      <LanguageBar
        source={source}
        target={target}
        onSourceChange={setSource}
        onTargetChange={setTarget}
      />

      <TranscriptList />

      <div className="border-border/60 bg-card/30 border-t px-5 py-4">
        <div className="relative">
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submitDraft();
              }
            }}
            placeholder="Type an utterance to preview the pipeline…"
            className="min-h-20 resize-none pr-24"
          />
          <div className="absolute right-2 bottom-2 flex items-center gap-1.5">
            <Button variant="ghost" size="icon" disabled aria-label="Push to talk">
              <Mic className="size-4" />
            </Button>
            <Button size="sm" onClick={submitDraft} disabled={!draft.trim()}>
              <Send />
              Translate
            </Button>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-muted-foreground text-[11px]">
            {note ?? "Enter to submit · Shift+Enter for a new line"}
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
