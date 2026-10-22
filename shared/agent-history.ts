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
