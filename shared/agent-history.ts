// What a saved conversation with the agent did, for the history list: edits
// still on the page (how many), only an answer, or edits all rolled back.
// Worked out by the server from the messages it keeps.

export type ConversationOutcome = "answer" | "edits" | "rolledback";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const editCount = (proposal: unknown) =>
  isRecord(proposal) && Array.isArray(proposal.edits) ? proposal.edits.length : 0;

export function outcomeOf(messages: readonly unknown[]): {
  outcome: ConversationOutcome;
  edits: number;
} {
  const answers = messages
    .filter((message): message is Record<string, unknown> => isRecord(message))
    .filter((message) => editCount(message.proposal) > 0);
  const live = answers.filter((m) => m.decision === "applied" || m.decision === "partial");
  const edits = live.reduce(
    (sum, m) =>
      sum + editCount(m.proposal) - (Array.isArray(m.rolledBack) ? m.rolledBack.length : 0),
    0,
  );
  if (answers.length === 0) return { outcome: "answer", edits: 0 };
  return live.length === 0 || edits <= 0
    ? { outcome: "rolledback", edits: 0 }
    : { outcome: "edits", edits };
}

// The conversation's name: what the agent called it in its first answer
// (`<title>…</title>`, 2–4 words), else the first question. Derived from
// the messages, so every save and every tab agree.
export const MAX_TITLE = 200;
const TITLE = /<title>([^<]*)<\/title>/;

export function answerTitle(text: string): string | null {
  const found = TITLE.exec(text)?.[1]?.replace(/\s+/g, " ").trim();
  return found ? found.slice(0, 80) : null;
}

export function conversationTitle(messages: readonly unknown[]): string {
  const list = messages.filter((message): message is Record<string, unknown> => isRecord(message));
  const firstAnswer = list.find((message) => message.role === "assistant");
  const named = typeof firstAnswer?.text === "string" ? answerTitle(firstAnswer.text) : null;
  if (named) return named;
  const question = list.find((message) => message.role === "user")?.text;
  return typeof question === "string" ? question.trim().slice(0, MAX_TITLE) : "";
}
