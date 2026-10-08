import { describe, expect, it } from "vitest";
import { nodesState, stateNodes } from "./page-doc.ts";

describe("page documents as data", () => {
  it("round-trips nodes with their fields and z-order", () => {
    const nodes = [
      { id: "b", type: "rect", x: 0, y: 0, width: 32, height: 32, icons: ["i1"], text: "API" },
      { id: "a", type: "line", x1: 0, y1: 0, x2: 10, y2: 10, points: [{ x: 5, y: 5 }] },
    ];
    expect(stateNodes(nodesState(nodes))).toEqual(nodes);
  });
});
