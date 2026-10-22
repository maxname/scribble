import { describe, expect, it } from "vitest";
import { outcomeOf } from "./agent-history.ts";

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
