import { describe, expect, it } from "vitest";
import { calloutPrinted, footnoteLetter, leaderPath, parseCallout } from "./callout";

describe("callouts", () => {
  it("keeps the settings, printing all but open questions by default", () => {
    expect(parseCallout({ kind: "risk", target: "b1", footnote: true, junk: 1 })).toEqual({
      kind: "risk",
      target: "b1",
      footnote: true,
    });
    expect(parseCallout(null)).toEqual({ kind: "note" });
    expect(calloutPrinted({ kind: "question" })).toBe(false);
    expect(calloutPrinted({ kind: "question", print: true })).toBe(true);
    expect(calloutPrinted({ kind: "warning" })).toBe(true);
  });

  it("runs the leader out of the block's facing side, across and into the box", () => {
    const target = { x: 0, y: 40, width: 200, height: 56 };
    const box = { x: 280, y: 0, width: 240, height: 64 };
    const edge = (side: string) => (side === "right" ? { x: 200, y: 68 } : { x: 0, y: 68 });
    const { dot, path } = leaderPath(target, box, edge as never);
    expect(dot).toEqual({ x: 200, y: 68 });
    expect(path).toEqual([
      { x: 200, y: 68 },
      { x: 240, y: 68 },
      { x: 240, y: 26 },
      { x: 280, y: 26 },
    ]);
  });

  it("letters footnotes a, b, … z, aa", () => {
    expect([0, 1, 25, 26].map(footnoteLetter)).toEqual(["a", "b", "z", "aa"]);
  });
});
