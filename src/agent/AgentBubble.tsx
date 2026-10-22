import { IconSparkles } from "@tabler/icons-react";
import { cn } from "cn";
import { useEffect, useState } from "react";
import { Icon } from "@/components/icon";

// The folded agent: a round button in the canvas' bottom-right corner. Its
// badge tells what the agent is doing (a ring: working; «?»: waiting for an
// answer; a dot: done) until the window is opened; a pill beside it says
// more and fades after 5 s.
export type BubbleStatus =
  | { kind: "idle" }
  | { kind: "hint" }
  | { kind: "working"; detail: string }
  | { kind: "ask"; detail: string }
  | { kind: "done"; detail: string; onRollback?: () => void };

const PILL_MS = 5000;

export function AgentBubble({ status, onOpen }: { status: BubbleStatus; onOpen(): void }) {
  const detail = "detail" in status ? status.detail : "";
  const [pill, setPill] = useState(true);
  // Each new status shows its pill again; every pill fades after 5 s, the
  // «Спросить агента ⌘J» hint too (the bubble itself stays).
  // biome-ignore lint/correctness/useExhaustiveDependencies: restart on a new status
  useEffect(() => {
    setPill(true);
    if (status.kind === "idle") return;
    const timer = window.setTimeout(() => setPill(false), PILL_MS);
    return () => window.clearTimeout(timer);
  }, [status.kind, detail]);

  const pillBox =
    "flex h-8 max-w-full items-center gap-2 whitespace-nowrap rounded-full border bg-card px-3 text-[12.5px] shadow-[0_4px_14px_rgb(40_33_29/.10)]";
  return (
    <div className="absolute right-4 bottom-4 z-20 flex max-w-[calc(100%-2rem)] flex-col items-end gap-2">
      {pill && status.kind === "hint" && (
        <div className="flex items-center gap-1.5 whitespace-nowrap rounded-[7px] bg-foreground px-2.5 py-1.5 text-background text-xs">
          Спросить агента <span className="font-mono text-[11px] opacity-70">⌘J</span>
        </div>
      )}
      {pill && status.kind === "working" && (
        <div className={pillBox} role="status">
          <span className="font-semibold">Агент</span>
          <span className="min-w-0 truncate text-muted-foreground">{detail}</span>
        </div>
      )}
      {pill && status.kind === "ask" && (
        <div className={pillBox} role="status">
          <span className="size-1.75 shrink-0 rounded-full bg-warning" />
          <span className="font-semibold">Агент ждёт ответа</span>
          <span className="min-w-0 truncate text-muted-foreground">{detail}</span>
        </div>
      )}
      {pill && status.kind === "done" && (
        <div className={pillBox} role="status">
          <span className="size-1.75 shrink-0 rounded-full bg-success" />
          <span className="font-semibold">Готово</span>
          <span className="min-w-0 truncate text-muted-foreground">{detail}</span>
          {status.onRollback && (
            <>
              <span className="h-4 w-px shrink-0 bg-border" />
              <button
                type="button"
                onClick={status.onRollback}
                className="font-medium text-primary hover:underline"
              >
                Откатить
              </button>
            </>
          )}
        </div>
      )}
      <button
        type="button"
        aria-label="Открыть чат агента"
        title="Агент · ⌘J"
        onClick={onOpen}
        className="relative flex size-10.5 shrink-0 items-center justify-center rounded-full border bg-card text-primary shadow-[0_6px_18px_rgb(40_33_29/.16)] hover:bg-accent"
      >
        <Icon icon={IconSparkles} className="size-4.5" />
        {status.kind === "working" && (
          <svg
            viewBox="0 0 48 48"
            aria-hidden="true"
            className="pointer-events-none absolute -inset-0.75 animate-spin [animation-duration:1.4s]"
          >
            <circle
              cx="24"
              cy="24"
              r="22"
              fill="none"
              strokeWidth="2.5"
              className="stroke-primary/18"
            />
            <circle
              cx="24"
              cy="24"
              r="22"
              fill="none"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="38 101"
              className="stroke-primary"
            />
          </svg>
        )}
        {status.kind === "ask" && (
          <span className="absolute -top-0.75 -right-0.75 flex size-4 items-center justify-center rounded-full border-2 border-card bg-warning font-bold text-[10px] text-background leading-none">
            ?
          </span>
        )}
        {status.kind === "done" && (
          <span
            className={cn(
              "absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-card bg-success",
            )}
          />
        )}
      </button>
    </div>
  );
}
