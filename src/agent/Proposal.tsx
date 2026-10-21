import {
  IconArrowBackUp,
  IconArrowRight,
  IconArrowsSplit,
  IconCheck,
  IconContainer,
  IconLock,
  IconMinus,
  IconPencil,
  IconPlus,
  IconRotate,
} from "@tabler/icons-react";
import { cn } from "cn";
import { useMemo, useRef } from "react";
import { useActivePage } from "@/canvas/active-page";
import type { StyledNode } from "@/canvas/doc";
import { useMe } from "@/collab/usePresence";
import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/plural";
import { agentWork } from "./activity";
import {
  type AgentMessage,
  canRollBack,
  currentPageSchema,
  reapplyBlocked,
  useAgent,
} from "./agent-store";
import { type AgentEdit, describeProposal, type ProposalRow, rollbackNote } from "./edits";
import { type LocalParticipant, localParticipants } from "./participants";
import type { AgentAsk, AgentWorkText, StepState } from "./work";
import { stepStates } from "./work";

export { plural } from "@/lib/plural";

export const CHANGES = ["правка", "правки", "правок"] as const;

const OP_ICONS = {
  set: IconPencil,
  add: IconPlus,
  connect: IconArrowRight,
  delete: IconMinus,
  wrap: IconContainer,
  bundle: IconArrowsSplit,
} as const;

const MAX_ROWS = 8;

interface Row extends ProposalRow {
  // The edits it stands for (indices in the answer).
  indices: number[];
}

// Rows of the same change on the same element(s) read as one («×2»).
function grouped(rows: readonly ProposalRow[]): Row[] {
  const out: Row[] = [];
  rows.forEach((row, index) => {
    const same = out.find(
      (other) => other.op === row.op && other.name === row.name && other.detail === row.detail,
    );
    if (same) same.indices.push(index);
    else out.push({ ...row, indices: [index] });
  });
  return out;
}

const seconds = (message: AgentMessage) =>
  message.startedAt && message.finishedAt
    ? `${Math.max(1, Math.round((message.finishedAt - message.startedAt) / 1000))} с`
    : "";

const time = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });

// What an answer did to the diagram: «Готово · 6 правок», each change with
// its own rollback, «Показать на холсте» and «Откатить всё»; after a reload
// (or a rollback) «Применить снова».
export function ResultCard({
  message,
  nodes,
  pageId,
  canEdit,
}: {
  message: AgentMessage;
  nodes: Map<string, StyledNode>;
  pageId: string;
  canEdit: boolean;
}) {
  const me = useMe();
  const rollBack = useAgent((state) => state.rollBack);
  const reapply = useAgent((state) => state.reapply);
  const show = useAgent((state) => state.show);
  const pageDoc = useActivePage((state) => state.doc);
  // The page's canvas, when it is open here and takes edits.
  const editor = useActivePage((state) =>
    state.pageId === pageId && state.access === "edit" ? state.editor : null,
  );
  const proposal = message.proposal;
  const fresh = useMemo(
    () => (proposal ? grouped(describeProposal([...nodes.values()], proposal)) : []),
    [nodes, proposal],
  );
  // The participants it left local, as the page has them now.
  const local = useMemo(
    () => (proposal ? localParticipants(proposal, [...nodes.values()]) : []),
    [nodes, proposal],
  );
  // Names as they were while the edits were being made (deleted elements
  // keep theirs).
  const kept = useRef(fresh);
  if (message.streaming || kept.current.length === 0) kept.current = fresh;
  const rows = kept.current;
  if (!proposal) return null;
  const count = proposal.edits.length;
  const back = new Set(message.rolledBack ?? []);
  const live = message.decision === "applied" || message.decision === "partial";
  const undoable = canEdit && live && canRollBack(message.id);
  // «Применить снова» (a conversation from history has one for all), not
  // for edits made for another version of the page (with why).
  const again = message.decision !== "applied" && !message.restored;
  const stale = reapplyBlocked(message, currentPageSchema(pageDoc));
  const by = me?.name ?? "Вы";
  // What the last rollback had to leave («… не тронул: его изменили после ответа»).
  const leftNote = message.lastRollback ? rollbackNote(message.lastRollback) : null;
  const status =
    message.decision === "rolledback"
      ? "Откачено"
      : message.decision === "partial"
        ? `Готово · ${count - back.size} из ${count} ${plural(count, CHANGES)}`
        : live
          ? `Готово · ${count} ${plural(count, CHANGES)}`
          : message.decision === "rejected"
            ? "Отклонено"
            : "Не применялось";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-col rounded-[10px] border bg-card p-1.5 shadow-control">
        <div className="flex items-center justify-between px-1.5 pt-0.5 pb-1.5 text-xs">
          <span className="flex items-center gap-1.5 font-semibold">
            <span
              className={cn(
                "size-1.75 rounded-full",
                live ? "bg-success" : "bg-muted-foreground/50",
              )}
            />
            {status}
          </span>
          <span className="text-muted-foreground">{live ? seconds(message) : ""}</span>
        </div>
        {rows.slice(0, MAX_ROWS).map((row) => {
          const gone = row.indices.every((index) => back.has(index));
          return (
            // A change: its sign on a tinted badge, the element's name and,
            // under it, what was done; its own rollback at the end.
            <div
              key={`${row.op}:${row.name}:${row.detail}`}
              className="flex min-h-7.5 items-center gap-2 px-1.5 text-[12.5px]"
            >
              <span
                className={cn(
                  "flex size-4.5 shrink-0 items-center justify-center rounded-[5px]",
                  gone
                    ? "bg-muted text-muted-foreground"
                    : row.op === "delete"
                      ? "bg-destructive/12 text-destructive"
                      : "bg-success/14 text-success",
                )}
              >
                <Icon icon={OP_ICONS[row.op]} className="size-3" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col leading-[1.35]">
                <span
                  className={cn("truncate", gone && "text-muted-foreground line-through")}
                  title={row.name}
                >
                  {row.name}
                </span>
                <span className="truncate text-[11.5px] text-muted-foreground" title={row.detail}>
                  {gone ? "откачено" : row.detail}
                  {!gone && row.indices.length > 1 && ` ×${row.indices.length}`}
                </span>
              </span>
              {undoable && !gone && (
                <button
                  type="button"
                  aria-label="Откатить эту правку"
                  title="Откатить эту правку"
                  onClick={() => rollBack(pageId, message.id, by, row.indices)}
                  className="flex size-6.5 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <Icon icon={IconArrowBackUp} className="size-3.5" />
                </button>
              )}
            </div>
          );
        })}
        {rows.length > MAX_ROWS && (
          <div className="px-1.5 py-1 text-[12px] text-muted-foreground">
            и ещё {rows.length - MAX_ROWS}
          </div>
        )}
        {proposal.skipped > 0 && (
          <div className="px-1.5 py-1 text-[12px] text-muted-foreground">
            Пропущено правок: {proposal.skipped}
          </div>
        )}
        {leftNote && (
          <div className="px-1.5 py-1 text-[12px] text-warning leading-snug">{leftNote}</div>
        )}
        {message.decision === "rolledback" && message.rollback && (
          <div className="px-1.5 py-1 text-[12px] text-muted-foreground">
            Откатил(а) {message.rollback.by} в {time.format(new Date(message.rollback.at))}
          </div>
        )}
        {canEdit && !message.streaming && count > 0 && (
          <div className="mt-1 flex justify-end gap-1.5 border-t px-0.5 pt-1.5">
            {live && message.touched && message.touched.length > 0 && (
              <Button variant="ghost" onClick={() => show(pageId, message.id)}>
                Показать на холсте
              </Button>
            )}
            {undoable ? (
              <Button variant="outline" onClick={() => rollBack(pageId, message.id, by)}>
                Откатить всё
              </Button>
            ) : (
              again && (
                <Button
                  variant="outline"
                  disabled={stale !== null}
                  onClick={() => reapply(pageId, message.id)}
                >
                  <Icon icon={IconRotate} data-icon="inline-start" />
                  Применить снова
                </Button>
              )
            )}
          </div>
        )}
        {canEdit && !message.streaming && count > 0 && !undoable && again && stale && (
          <div className="px-1.5 pt-1 text-[12px] text-muted-foreground leading-snug">{stale}</div>
        )}
      </div>
      {canEdit && editor && !message.streaming && local.length > 0 && (
        <LocalParticipants
          local={local}
          onAdd={(item) => editor.makeParticipantBlock(item.sequence, item.participant)}
        />
      )}
      {undoable && (
        <span className="text-[11.5px] text-muted-foreground">
          Одна запись в истории проекта · ⌘Z откатывает весь ответ.
        </span>
      )}
    </div>
  );
}

const MAX_LOCAL = 4;

// «Не нашёл X на схеме — сделал локального участника X. Добавить блок на
// схему?» per participant a sequence of the answer stands for no block
// with, each with «Добавить на схему» (a block beside the diagram, linked
// to it: one undo step).
function LocalParticipants({
  local,
  onAdd,
}: {
  local: readonly LocalParticipant[];
  onAdd(item: LocalParticipant): void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {local.slice(0, MAX_LOCAL).map((item) => (
        <div
          key={`${item.sequence}:${item.participant}`}
          className="flex flex-col items-start gap-1.5 text-[12.5px] text-muted-foreground leading-normal"
        >
          <span>
            Не нашёл {item.name} на схеме — сделал локального участника{" "}
            <b className="font-semibold text-foreground">{item.name}</b>. Добавить блок на схему?
          </span>
          <Button
            variant="outline"
            className="h-7 rounded-[7px] px-2.5 text-[12.5px] text-foreground"
            onClick={() => onAdd(item)}
          >
            Добавить на схему
          </Button>
        </div>
      ))}
      {local.length > MAX_LOCAL && (
        <span className="text-[12px] text-muted-foreground">
          и ещё {local.length - MAX_LOCAL} {plural(local.length - MAX_LOCAL, PARTICIPANTS)}
        </span>
      )}
    </div>
  );
}

const PARTICIPANTS = ["участник", "участника", "участников"] as const;

// «Фрейм «PROD» закрыт для правок других, пока …» — the agent's area
// (src/agent/activity.ts), when it works inside frames.
export function LockNote({
  nodes,
  edits,
  until,
}: {
  nodes: Map<string, StyledNode>;
  edits: readonly AgentEdit[];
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

function StepIcon({ state }: { state: StepState }) {
  if (state === "done") {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
        <Icon icon={IconCheck} className="size-3" />
      </span>
    );
  }
  if (state === "now") {
    return (
      <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
    );
  }
  if (state === "ask") {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-warning font-bold text-[10px] text-background">
        ?
      </span>
    );
  }
  return (
    <span className="size-4 shrink-0 rounded-full border-[1.5px] border-input border-dashed" />
  );
}

// The agent's plan, step by step, while it works (and up to its question).
export function WorkSteps({ work, streaming }: { work: AgentWorkText; streaming: boolean }) {
  const states = stepStates(work, streaming);
  if (work.plan.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5" role="status">
      {work.plan.map((step, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: the plan only grows at the end
          key={index}
          className={cn(
            "flex items-start gap-2 text-[12.5px] leading-snug",
            states[index] === "now" ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <StepIcon state={states[index] ?? "next"} />
          <span>{states[index] === "ask" ? `${step}: нужен ответ` : step}</span>
        </div>
      ))}
    </div>
  );
}

// The agent's question: the options as buttons (the answer becomes the next
// message); the rest of the work is already on the page.
export function AskCard({
  ask,
  active,
  applied,
  onPick,
}: {
  ask: AgentAsk;
  active: boolean;
  applied: boolean;
  onPick(text: string): void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-warning/40 bg-card p-2.5 shadow-control">
      <span className="whitespace-pre-line text-[13px] leading-snug">{ask.question}</span>
      {ask.options.length > 0 && (
        <div className="flex flex-col items-start gap-1.5">
          {ask.options.map((option) => (
            <Button
              key={option}
              variant="outline"
              disabled={!active}
              className="h-auto min-h-7 justify-start whitespace-normal rounded-[7px] px-2.5 py-1 text-left text-[12.5px]"
              onClick={() => onPick(option)}
            >
              {option}
            </Button>
          ))}
        </div>
      )}
      {active && (
        <span className="text-[11.5px] text-muted-foreground">
          Или напишите свой вариант ниже.{applied ? " Остальное агент уже применил." : ""}
        </span>
      )}
    </div>
  );
}
