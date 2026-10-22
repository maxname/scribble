import { type AgentEdit, agentEditSchema, MAX_EDITS } from "./edits";

// An answer that changes the diagram, as the agent writes it:
//   <plan>
//   - Прочитаю контур DEV
//   - Проложу 2 линии
//   </plan>
//   <edits step="2">[…]</edits>      applied as soon as it closes
//   <ask step="3">Вопрос?
//   >> Вариант 1
//   >> Вариант 2
//   </ask>
// and words around them; a first answer starts with the conversation's
// name, <title>…</title> (shared/agent-history.ts reads it), never shown. Pure: parsed again on every streamed piece.

export interface EditsBlock {
  // 1-based plan step (0: none given).
  step: number;
  // Present once the block has closed.
  edits: AgentEdit[] | null;
  // Objects that did not validate.
  skipped: number;
}

export interface AgentAsk {
  step: number;
  question: string;
  options: string[];
}

export interface AgentWorkText {
  // The words of the answer, without the blocks.
  text: string;
  plan: string[];
  blocks: EditsBlock[];
  ask: AgentAsk | null;
  // A block (edits or ask) has started but not ended: still streaming.
  open: boolean;
}

const BLOCK = /<(title|plan|edits|ask)(?:\s+step="(\d+)")?\s*>([\s\S]*?)(?:<\/\1>|$)/g;

function parseEditsBody(body: string): { edits: AgentEdit[]; skipped: number } {
  const json = body
    .trim()
    .replace(/^```(?:json)?\s*/, "")
    .replace(/```$/, "");
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { edits: [], skipped: 1 };
  }
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { edits?: unknown })?.edits)
      ? (raw as { edits: unknown[] }).edits
      : [];
  const edits: AgentEdit[] = [];
  let skipped = 0;
  for (const item of list.slice(0, MAX_EDITS)) {
    const parsed = agentEditSchema.safeParse(item);
    if (parsed.success) edits.push(parsed.data);
    else skipped++;
  }
  return { edits, skipped: skipped + Math.max(0, list.length - MAX_EDITS) };
}

const listItems = (body: string) =>
  body
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);

export function parseWork(answer: string): AgentWorkText {
  const plan: string[] = [];
  const blocks: EditsBlock[] = [];
  let ask: AgentAsk | null = null;
  let open = false;
  let text = "";
  let at = 0;
  for (const match of answer.matchAll(BLOCK)) {
    const [whole, kind, step, body = ""] = match;
    text += answer.slice(at, match.index);
    at = (match.index ?? 0) + whole.length;
    const closed = whole.endsWith(`</${kind}>`);
    if (!closed && kind !== "title") open = true;
    if (kind === "title") {
      // The conversation's name (the window's title), not the answer's words.
    } else if (kind === "plan") {
      plan.push(...listItems(body).slice(0, 12));
    } else if (kind === "edits") {
      const parsed = closed ? parseEditsBody(body) : null;
      blocks.push({
        step: Number(step) || 0,
        edits: parsed ? parsed.edits : null,
        skipped: parsed?.skipped ?? 0,
      });
    } else if (closed) {
      const lines = body.split("\n");
      const options = lines
        .filter((line) => line.trim().startsWith(">>"))
        .map((line) => line.trim().slice(2).trim())
        .filter(Boolean)
        .slice(0, 4);
      const question = lines
        .filter((line) => !line.trim().startsWith(">>"))
        .join("\n")
        .trim();
      if (question) ask = { step: Number(step) || 0, question, options };
    }
  }
  text += answer.slice(at);
  // A tag being typed at the very end («<ed») is not shown either.
  text = text.replace(/<[a-z]{0,6}$/, "");
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), plan, blocks, ask, open };
}

export type StepState = "done" | "now" | "ask" | "next";

// Where each plan step is: after a question, the steps before it are done
// and the rest wait; while streaming, the step whose edits are being written
// (or the one after the last applied) is under way; otherwise all are done.
export function stepStates(work: AgentWorkText, streaming: boolean): StepState[] {
  const { ask, blocks } = work;
  if (ask) {
    const at = ask.step || work.plan.length;
    return work.plan.map((_, i) => (i + 1 < at ? "done" : i + 1 === at ? "ask" : "next"));
  }
  if (!streaming) return work.plan.map(() => "done");
  const last = blocks.at(-1);
  const current = !last ? 1 : last.edits ? last.step + 1 : last.step || 1;
  return work.plan.map((_, i) => (i + 1 < current ? "done" : i + 1 === current ? "now" : "next"));
}
