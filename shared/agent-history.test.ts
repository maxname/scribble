import { describe, expect, it } from "vitest";
import { answerTitle, conversationTitle, outcomeOf } from "./agent-history.ts";

describe("conversationTitle", () => {
  const question = { role: "user", text: "  Нарисуй последовательность оплаты заказа  " };
  it("takes the name the agent gave in its first answer", () => {
    const answer = {
      role: "assistant",
      text: "<title> Последовательность\n оплаты </title>\nСоздал фрейм.",
    };
    expect(conversationTitle([question, answer])).toBe("Последовательность оплаты");
  });
  it("falls back to the first question, and ignores later names", () => {
    const plain = { role: "assistant", text: "Создал фрейм." };
    const later = { role: "assistant", text: "<title>Другое</title>" };
    expect(conversationTitle([question, plain, question, later])).toBe(
      "Нарисуй последовательность оплаты заказа",
    );
    expect(conversationTitle([question])).toBe("Нарисуй последовательность оплаты заказа");
    expect(conversationTitle([])).toBe("");
  });
  it("reads a closed, non-empty tag only", () => {
    expect(answerTitle("<title>Оплата")).toBeNull();
    expect(answerTitle("<title> </title>")).toBeNull();
    expect(answerTitle(`<title>${"а".repeat(100)}</title>`)).toHaveLength(80);
  });
});

describe("outcomeOf", () => {
  const edits = (n: number) => ({
    edits: Array.from({ length: n }, (_, i) => ({ op: "delete" as const, id: `n${i}` })),
    ids: {},
    skipped: 0,
  });
  it("tells edits, a plain answer and a rollback apart", () => {
    expect(outcomeOf([{ id: "1", role: "assistant", text: "Ответ" }])).toEqual({
      outcome: "answer",
      edits: 0,
    });
    expect(
      outcomeOf([
        { id: "1", role: "assistant", text: "", proposal: edits(6), decision: "applied" },
        {
          id: "2",
          role: "assistant",
          text: "",
          proposal: edits(3),
          decision: "partial",
          rolledBack: [0],
        },
      ]),
    ).toEqual({ outcome: "edits", edits: 8 });
    expect(
      outcomeOf([
        { id: "1", role: "assistant", text: "", proposal: edits(2), decision: "rolledback" },
      ]),
    ).toEqual({ outcome: "rolledback", edits: 0 });
  });

  it("reads stored messages of any shape", () => {
    expect(outcomeOf([null, "junk", { proposal: "junk" }, { proposal: { edits: 3 } }])).toEqual({
      outcome: "answer",
      edits: 0,
    });
  });
});
