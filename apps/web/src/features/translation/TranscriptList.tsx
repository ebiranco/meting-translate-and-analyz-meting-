import { Captions } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface DemoLine {
  id: string;
  speaker: string;
  initials: string;
  timestamp: string;
  sourceLanguage: string;
  source: string;
  target: string;
}

const DEMO_LINES: DemoLine[] = [
  {
    id: "demo-1",
    speaker: "Ana Ribeiro",
    initials: "AR",
    timestamp: "00:04",
    sourceLanguage: "PT",
    source: "Bom dia a todos. Vamos começar com a revisão do roadmap.",
    target: "Good morning everyone. Let's start with the roadmap review.",
  },
  {
    id: "demo-2",
    speaker: "Daniel Costa",
    initials: "DC",
    timestamp: "00:11",
    sourceLanguage: "PT",
    source: "A prioridade é a captura de áudio do sistema com latência baixa.",
    target: "The priority is system audio capture with low latency.",
  },
  {
    id: "demo-3",
    speaker: "Mira Sato",
    initials: "MS",
    timestamp: "00:19",
    sourceLanguage: "JA",
    source: "了解しました。CPU だけで動くモデルを選びましょう。",
    target: "Understood. Let's choose models that run on CPU alone.",
  },
];

export function TranscriptList() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="text-muted-foreground flex items-center justify-between px-5 pt-4 pb-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5">
          <Captions className="size-3.5" aria-hidden="true" />
          Live transcript preview
        </span>
        <Badge variant="outline">demo data</Badge>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-6">
        {DEMO_LINES.map((line) => (
          <article key={line.id} className="group flex gap-3">
            <div className="bg-secondary text-secondary-foreground ring-border mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-[10px] font-semibold ring-1">
              {line.initials}
            </div>

            <div className="min-w-0 flex-1">
              <header className="mb-1 flex items-center gap-2">
                <span className="text-xs font-medium">{line.speaker}</span>
                <span className="text-muted-foreground/70 font-mono text-[10px]">
                  {line.timestamp}
                </span>
                <Badge variant="outline" className="px-1.5 py-0 text-[9px]">
                  {line.sourceLanguage}
                </Badge>
              </header>

              <p className="text-foreground text-sm leading-relaxed">{line.source}</p>
              <p
                className={cn(
                  "border-primary/50 text-muted-foreground mt-1.5 border-l-2 pl-3 text-[13px] leading-relaxed",
                )}
              >
                {line.target}
              </p>
            </div>
          </article>
        ))}

        <p className="text-muted-foreground/60 pt-2 text-center text-[11px]">
          Placeholder transcript · live audio pipeline is not connected in Phase 1
        </p>
      </div>
    </div>
  );
}
