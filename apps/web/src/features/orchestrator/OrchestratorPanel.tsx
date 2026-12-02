import { Bot, RefreshCw, Send, Sparkles, User, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { ProgressSnapshot } from "@app/shared";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { fetchProgress, sendOrchestratorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

const QUICK_PROMPTS = [
  "Give me a progress report",
  "Set phase to 3",
  "Set progress to 75%",
  "Change the TTS voice to en_US-amy-medium",
] as const;

interface ChatMessage {
  id: string;
  role: "user" | "orchestrator";
  text: string;
}

const WELCOME: ChatMessage = {
  id: "welcome",
  role: "orchestrator",
  text:
    "I am the local VoxLink orchestrator. Ask for a progress report, move the phase, " +
    "or change a setting such as the TTS voice. Everything stays on this machine.",
};

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function OrchestratorPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [progress, setProgress] = useState<ProgressSnapshot | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await fetchProgress();
      setProgress(next);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load progress");
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void refresh();
  }, [open, refresh]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, sending]);

  if (!open) return null;

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || sending) return;

    setMessages((current) => [
      ...current,
      { id: newId(), role: "user", text: message },
    ]);
    setDraft("");
    setSending(true);
    setError(null);

    try {
      const response = await sendOrchestratorMessage(message);
      setProgress(response.progress);
      setMessages((current) => [
        ...current,
        { id: newId(), role: "orchestrator", text: response.reply },
      ]);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "The orchestrator did not respond",
      );
    } finally {
      setSending(false);
    }
  };

  const percent = progress?.percentComplete ?? 0;
  const phase = progress?.phase ?? 1;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close orchestrator dashboard"
        className="absolute inset-0 cursor-default bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="In-App Orchestrator"
        className="bg-background relative flex h-full w-full max-w-md flex-col border-l shadow-2xl"
      >
        <header className="border-border/60 flex items-start justify-between gap-3 border-b px-5 py-4">
          <div className="flex items-start gap-2.5">
            <div className="bg-primary/15 text-primary ring-primary/25 mt-0.5 grid size-8 place-items-center rounded-lg ring-1">
              <Sparkles className="size-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight">Orchestrator</h2>
              <p className="text-muted-foreground text-[11px]">
                Local agent · reads and writes SQLite · no network
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" aria-label="Close orchestrator" onClick={onClose}>
            <X />
          </Button>
        </header>

        <div className="border-border/60 border-b px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium">
              Phase {phase} of 4
            </span>
            <Badge variant="outline" className="font-mono">
              {percent}%
            </Badge>
          </div>
          <div
            className="bg-muted mt-2 h-2 overflow-hidden rounded-full"
            role="progressbar"
            aria-label="Build progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div
              className="bg-primary h-full rounded-full transition-all duration-500"
              style={{ width: `${percent}%` }}
            />
          </div>
          <div className="mt-2 flex gap-1" aria-hidden="true">
            {[1, 2, 3, 4].map((step) => (
              <span
                key={step}
                className={cn(
                  "h-1 flex-1 rounded-full",
                  step <= phase ? "bg-primary/70" : "bg-muted",
                )}
              />
            ))}
          </div>
          <p className="text-muted-foreground mt-2 line-clamp-3 text-[11px] leading-snug">
            {progress?.summary || "No progress summary recorded yet."}
          </p>
        </div>

        <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {messages.map((message) => (
            <div
              key={message.id}
              className={cn(
                "flex gap-2",
                message.role === "user" ? "flex-row-reverse" : "flex-row",
              )}
            >
              <div
                className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-full",
                  message.role === "user"
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground",
                )}
                aria-hidden="true"
              >
                {message.role === "user" ? (
                  <User className="size-3.5" />
                ) : (
                  <Bot className="size-3.5" />
                )}
              </div>
              <div
                className={cn(
                  "max-w-[85%] rounded-lg px-3 py-2 text-[12px] leading-relaxed whitespace-pre-wrap",
                  message.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "border-border/60 bg-card border",
                )}
              >
                {message.text}
              </div>
            </div>
          ))}

          {sending ? (
            <p className="text-muted-foreground flex items-center gap-2 text-[11px]">
              <RefreshCw className="size-3 animate-spin" aria-hidden="true" />
              Orchestrator is thinking…
            </p>
          ) : null}
        </div>

        <div className="border-border/60 flex flex-wrap gap-1.5 border-t px-5 py-3">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={sending}
              onClick={() => void send(prompt)}
              className="border-border/70 bg-card/60 hover:bg-accent disabled:opacity-50 rounded-full border px-2.5 py-1 text-[10px] transition-colors"
            >
              {prompt}
            </button>
          ))}
        </div>

        <div className="border-border/60 border-t px-5 py-4">
          <div className="relative">
            <Textarea
              value={draft}
              autoFocus
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(draft);
                }
              }}
              placeholder="Ask for a progress report or change a setting…"
              className="min-h-16 resize-none pr-12"
              aria-label="Message the orchestrator"
            />
            <Button
              size="icon"
              className="absolute right-2 bottom-2"
              onClick={() => void send(draft)}
              disabled={!draft.trim() || sending}
              aria-label="Send message"
            >
              <Send className="size-4" />
            </Button>
          </div>
          {error ? (
            <p className="text-destructive mt-2 text-[11px]" role="alert">
              {error}
            </p>
          ) : (
            <p className="text-muted-foreground mt-2 text-[10px]">
              Enter to send · Shift+Enter for a new line · local only
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
