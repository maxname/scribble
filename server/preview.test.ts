import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { PREVIEW_VERSION } from "../shared/preview.ts";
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
      version: PREVIEW_VERSION,
    });
  });

  // A stored page not opened since a schema step: read converted.
  it("reads a stored page converted", () => {
    const doc = page();
    doc.getMap<Y.Map<unknown>>("nodes").set(
      "f",
      new Y.Map<unknown>(
        Object.entries({
          type: "frame",
          frameType: "sequence",
          text: "Вход",
          x: 0,
          y: 200,
          width: 100,
          height: 100,
        }),
      ),
    );
    const frames = statePreview(Y.encodeStateAsUpdate(doc)).frames ?? [];
    expect(frames.map((frame) => frame.name)).toEqual(["Вход"]);
    expect(frames[0]).not.toHaveProperty("type");
  });
});
