import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { documentPreview, statePreview } from "./preview.ts";

function page(): Y.Doc {
  const doc = new Y.Doc();
  const nodes = doc.getMap<Y.Map<unknown>>("nodes");
  const order = doc.getArray<string>("order");
  const add = (id: string, fields: Record<string, unknown>) => {
    const node = new Y.Map<unknown>();
    for (const [key, value] of Object.entries(fields)) node.set(key, value);
    nodes.set(id, node);
    order.push([id]);
  };
  add("b", {
    type: "rect",
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    fillStyle: "solid",
    fillColor: "paper",
  });
  add("a", { type: "ellipse", x: 100, y: 0, width: 100, height: 100 });
  return doc;
}

describe("documentPreview", () => {
  it("reads the nodes in z-order", () => {
    const preview = documentPreview(page());
    expect(preview?.shapes.map((shape) => shape.k)).toEqual(["r", "e"]);
    expect(preview?.aspect).toBe(2);
  });

  it("works from an encoded state", () => {
    const state = Y.encodeStateAsUpdate(page());
    expect(statePreview(state)?.shapes).toHaveLength(2);
    expect(statePreview(Y.encodeStateAsUpdate(new Y.Doc()))).toEqual({
      aspect: 1,
      shapes: [],
      frames: [],
    });
  });
});
