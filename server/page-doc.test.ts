import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { PAGE_SCHEMA, pageSchema } from "../shared/page-schema.ts";
import { migratedNodes, migratedPage, nodesState, stateNodes } from "./page-doc.ts";

describe("page documents as data", () => {
  it("round-trips nodes with their fields and z-order", () => {
    const nodes = [
      { id: "b", type: "rect", x: 0, y: 0, width: 32, height: 32, icons: ["i1"], text: "API" },
      { id: "a", type: "line", x1: 0, y1: 0, x2: 10, y2: 10, points: [{ x: 5, y: 5 }] },
    ];
    expect(stateNodes(nodesState(nodes))).toEqual(nodes);
  });

  it("marks a document made of nodes with their schema (the current one unless said)", () => {
    const schemaOf = (state: Uint8Array) => {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, state);
      return pageSchema(doc);
    };
    expect(schemaOf(nodesState([]))).toBe(PAGE_SCHEMA);
    expect(schemaOf(nodesState([], 0))).toBe(0);
  });
});

describe("migratedPage", () => {
  const frame = { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "Вход" };

  it("reads a stored page converted, leaving the stored state as it was", () => {
    const state = nodesState([{ ...frame, frameType: "sequence" }], 0);
    const kept = state.slice();
    expect(stateNodes(state)[0]?.frameType).toBe("sequence");
    expect(migratedPage(state)).toEqual({ schema: PAGE_SCHEMA, nodes: [frame] });
    expect(migratedNodes(state)).toEqual([frame]);
    expect(state).toEqual(kept);
  });

  it("reads a page of a newer schema as it is", () => {
    const state = nodesState([{ ...frame, frameType: "sequence" }], PAGE_SCHEMA + 1);
    expect(migratedPage(state)).toEqual({
      schema: PAGE_SCHEMA + 1,
      nodes: [{ ...frame, frameType: "sequence" }],
    });
  });
});
