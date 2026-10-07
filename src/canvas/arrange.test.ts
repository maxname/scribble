import { describe, expect, it } from "vitest";
import { arrange } from "./arrange";
import type { ShapeNode } from "./geometry";

const at = (id: string, x: number): ShapeNode => ({
  id,
  type: "rect",
  x,
  y: 0,
  width: 32,
  height: 32,
});
// a, b, c overlap each other; far is elsewhere. Bottom → top: a, far, b, c.
const a = at("a", 0);
const far = at("far", 500);
const b = at("b", 16);
const c = at("c", 24);
const nodes = [a, far, b, c];

describe("arrange", () => {
  it("brings to front and sends to back keeping the selection's order", () => {
    expect(arrange(nodes, new Set(["a", "b"]), "front")).toEqual(["far", "c", "a", "b"]);
    expect(arrange(nodes, new Set(["c", "far"]), "back")).toEqual(["far", "c", "a", "b"]);
  });

  it("moves forward past the next overlapping node, skipping unrelated ones", () => {
    expect(arrange(nodes, new Set(["a"]), "forward")).toEqual(["far", "b", "a", "c"]);
    expect(arrange(nodes, new Set(["c"]), "backward")).toEqual(["a", "far", "c", "b"]);
  });

  it("leaves nodes with nothing to pass where they are", () => {
    expect(arrange(nodes, new Set(["c"]), "forward")).toEqual(["a", "far", "b", "c"]);
    expect(arrange(nodes, new Set(["far"]), "forward")).toEqual(["a", "far", "b", "c"]);
  });

  it("moves a selected block without reordering it", () => {
    // b passes c, then a passes c too: the block ends on top, a still below b.
    expect(arrange(nodes, new Set(["a", "b"]), "forward")).toEqual(["far", "c", "a", "b"]);
  });
});
