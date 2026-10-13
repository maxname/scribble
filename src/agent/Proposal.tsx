import {
  IconArrowRight,
  IconCheck,
  IconLock,
  IconMinus,
  IconPencil,
  IconPlus,
  IconSparkles,
} from "@tabler/icons-react";
import { useMemo, useRef } from "react";
import { useActivePage } from "@/canvas/active-page";
import type { StyledNode } from "@/canvas/doc";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { agentWork } from "./activity";
import { type AgentMessage, type Decision, useAgent } from "./agent-store";
import { describeProposal, type Proposal, type ProposalRow } from "./edits";

export function plural(n: number, [one, few, many]: readonly [string, string, string]): string {
  const tens = n % 100;
  const units = n % 10;
  if (units === 1 && tens !== 11) return one;
  if (units >= 2 && units <= 4 && (tens < 12 || tens > 14)) return few;
  return many;
}

export const CHANGES = ["изменение", "изменения", "изменений"] as const;

// Applies or drops the proposal of an answer: the canvas shows the page's
// pending proposal (PageCanvas), so applying is the editor's step.
export function useDecide(pageId: string) {
  const decide = useAgent((state) => state.decide);
  const editor = useActivePage((state) => state.editor);
  return (messageId: string, decision: Exclude<Decision, "pending" | "dropped">) => {
    if (decision === "applied" && !editor?.applyProposal()) return;
    decide(pageId, messageId, decision);
  };
}

const OP_ICONS = {
  set: IconPencil,
  add: IconPlus,
  connect: IconArrowRight,
  delete: IconMinus,
} as const;

const MAX_ROWS = 8;

// Rows of the same change on the same element(s) read as one («×2»).
function grouped(rows: readonly ProposalRow[]) {
  const out: (ProposalRow & { count: number })[] = [];
  for (const row of rows) {
    const same = out.find(
      (other) => other.op === row.op && other.name === row.name && other.detail === row.detail,
    );
    if (same) same.count++;
    else out.push({ ...row, count: 1 });
  }
  return out;
}

const DONE: Partial<Record<Decision, string>> = {
  applied: "Применено. Отменить — ⌘Z.",
  rejected: "Отклонено, схема не менялась.",
  dropped: "Не применялось.",
};

// The proposal under the agent's answer: what changes, Отклонить / Применить.
export function ProposalCard({
  message,
  proposal,
  nodes,
  pageId,
  canEdit,
}: {
  message: AgentMessage;
  proposal: Proposal;
  nodes: Map<string, StyledNode>;
  pageId: string;
  canEdit: boolean;
}) {
  const decideAs = useDecide(pageId);
  const pending = message.decision === "pending";
  const fresh = useMemo(
    () => grouped(describeProposal([...nodes.values()], proposal)),
    [nodes, proposal],
  );
  // Names as they were before the decision (deleted elements keep theirs).
  const kept = useRef(fresh);
  if (pending) kept.current = fresh;
  const rows = pending ? fresh : kept.current;
  const count = proposal.edits.length;
  return (
    <div className="flex flex-col gap-1.5">
      {pending && (
        <p className="text-[12.5px] text-muted-foreground leading-snug">
          Правки видны на холсте, схема пока не изменена.
        </p>
      )}
      <div className="flex flex-col rounded-[10px] border bg-card p-1.5 shadow-control">
        <div className="flex items-center justify-between px-1.5 pt-0.5 pb-1.5 text-xs">
          <span className="font-semibold">Предложение</span>
          <span className="text-muted-foreground">
            {count} {plural(count, CHANGES)}
          </span>
        </div>
        {rows.slice(0, MAX_ROWS).map((row) => (
          <div
            key={`${row.op}:${row.name}:${row.detail}`}
            className="flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[12.5px]"
          >
            <Icon
              icon={OP_ICONS[row.op]}
              className={
                row.op === "delete"
                  ? "size-3.5 shrink-0 text-destructive"
                  : "size-3.5 shrink-0 text-success"
              }
            />
            <span className="min-w-0 flex-1 truncate" title={row.name}>
              {row.name}
            </span>
            <span
              className="max-w-[45%] shrink-0 truncate text-muted-foreground"
              title={row.detail}
            >
              {row.detail}
              {row.count > 1 && ` ×${row.count}`}
            </span>
          </div>
        ))}
        {rows.length > MAX_ROWS && (
          <div className="px-1.5 py-1 text-[12px] text-muted-foreground">
            и ещё {rows.length - MAX_ROWS}
          </div>
        )}
        {proposal.skipped > 0 && (
          <div className="px-1.5 py-1 text-[12px] text-muted-foreground">
            Пропущено непонятных правок: {proposal.skipped}
          </div>
        )}
        {pending && canEdit ? (
          <div className="mt-1 flex justify-end gap-1.5 border-t px-0.5 pt-1.5">
            <Button variant="ghost" onClick={() => decideAs(message.id, "rejected")}>
              Отклонить
            </Button>
            <Button onClick={() => decideAs(message.id, "applied")}>Применить</Button>
          </div>
        ) : (
          <div className="mt-1 flex items-center gap-1.5 border-t px-1.5 pt-1.5 pb-0.5 text-[12px] text-muted-foreground">
            {message.decision === "applied" && (
              <Icon icon={IconCheck} className="size-3.5 text-success" />
            )}
            {pending
              ? "Применить правки может редактор."
              : message.decision === "applied" && message.restored
                ? "Применено."
                : DONE[message.decision ?? "dropped"]}
          </div>
        )}
      </div>
      {pending && canEdit && (
        <span className="text-[11.5px] text-muted-foreground">
          Применится одной записью в истории, отменяется ⌘Z.
        </span>
      )}
      {pending && canEdit && (
        <LockNote
          nodes={nodes}
          edits={proposal.edits}
          until="пока вы не примете или не отклоните правки"
        />
      )}
    </div>
  );
}

// Over the canvas while a proposal is previewed.
export function ProposalBar({
  pageId,
  messageId,
  count,
}: {
  pageId: string;
  messageId: string;
  count: number;
}) {
  const decideAs = useDecide(pageId);
  return (
    <section
      aria-label="Предложение агента"
      className="absolute bottom-18 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2.5 whitespace-nowrap rounded-[11px] border bg-card py-1.5 pr-1.5 pl-3 shadow-float"
    >
      <Icon icon={IconSparkles} className="size-4 text-primary" />
      <span className="font-semibold text-[13px]">Предложение агента</span>
      <span className="text-[12.5px] text-muted-foreground">
        {count} {plural(count, CHANGES)}
      </span>
      <span className="h-5 w-px bg-border" />
      <Button variant="ghost" onClick={() => decideAs(messageId, "rejected")}>
        Отклонить
      </Button>
      <Button onClick={() => decideAs(messageId, "applied")}>Применить всё</Button>
    </section>
  );
}

// «Фрейм «PROD» закрыт для правок других, пока …» — the agent's area
// (src/agent/activity.ts), when it works inside frames.
export function LockNote({
  nodes,
  edits,
  until,
}: {
  nodes: Map<string, StyledNode>;
  edits: Proposal["edits"];
  until: string;
}) {
  const { place, area } = useMemo(() => agentWork([...nodes.values()], edits), [nodes, edits]);
  if (area.length === 0) return null;
  const what = place
    ? `${area.length > 1 ? "Фреймы" : "Фрейм"} ${place} ${area.length > 1 ? "закрыты" : "закрыт"}`
    : "Эти элементы закрыты";
  return (
    <div className="flex items-start gap-2 text-[11.5px] text-muted-foreground leading-snug">
      <Icon icon={IconLock} className="mt-px size-3.5 shrink-0" />
      <span>
        {what} для правок других, {until}.
      </span>
    </div>
  );
}

// The agent's progress while it writes edits.
export function DraftSteps({
  nodes,
  edits,
  onStop,
}: {
  nodes: Map<string, StyledNode>;
  edits: Proposal["edits"];
  onStop(): void;
}) {
  const blocks = [...nodes.values()].filter((node) => node.type !== "line").length;
  const lines = nodes.size - blocks;
  const step = (state: "done" | "now" | "next", text: string) => (
    <div
      className={
        state === "now"
          ? "flex items-start gap-2 text-[12.5px] text-foreground leading-snug"
          : "flex items-start gap-2 text-[12.5px] text-muted-foreground leading-snug"
      }
    >
      {state === "done" ? (
        <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
          <Icon icon={IconCheck} className="size-3" />
        </span>
      ) : state === "now" ? (
        <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
      ) : (
        <span className="size-4 shrink-0 rounded-full border-[1.5px] border-input border-dashed" />
      )}
      <span>{text}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-2" role="status">
      <div className="flex flex-col gap-1.5">
        {step(
          "done",
          `Прочитал страницу: ${blocks} ${plural(blocks, ["блок", "блока", "блоков"])}, ${lines} ${plural(lines, ["линия", "линии", "линий"])}`,
        )}
        {step("now", edits.length > 0 ? `Готовлю правки · ${edits.length}` : "Готовлю правки…")}
        {step("next", "Покажу их на холсте до применения")}
      </div>
      <LockNote nodes={nodes} edits={edits} until="пока я работаю" />
      <div>
        <Button variant="outline" onClick={onStop}>
          Остановить
        </Button>
      </div>
    </div>
  );
}
