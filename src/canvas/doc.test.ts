import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { addNode, deleteNode, NODES, ORDER, observeNodes, readNodes, updateNode } from "./doc";

const square = { type: "rect", x: 0, y: 0, width: 32, height: 32 } as const;

describe("canvas document", () => {
  it("adds nodes in z-order and reads them back", () => {
    const doc = new Y.Doc();
    const a = addNode(doc, square, "a");
    const b = addNode(doc, { type: "line", x1: 0, y1: 0, x2: 64, y2: 0 }, "b");
    expect(readNodes(doc)).toEqual([
      { id: a, ...square },
      { id: b, type: "line", x1: 0, y1: 0, x2: 64, y2: 0 },
    ]);
  });

  it("updates only changed fields", () => {
    const doc = new Y.Doc();
    addNode(doc, square, "a");
    const updates = vi.fn();
    doc.on("update", updates);
    updateNode(doc, "a", { x: 0, y: 16 });
    expect(readNodes(doc)[0]).toMatchObject({ x: 0, y: 16 });
    expect(updates).toHaveBeenCalledOnce();
    updateNode(doc, "a", { x: 0, y: 16 });
    expect(updates).toHaveBeenCalledOnce();
  });

  it("deletes nodes from both the map and the order", () => {
    const doc = new Y.Doc();
    addNode(doc, square, "a");
    addNode(doc, square, "b");
    deleteNode(doc, "a");
    expect(readNodes(doc).map((n) => n.id)).toEqual(["b"]);
    expect(doc.getArray(ORDER).toArray()).toEqual(["b"]);
  });

  it("merges concurrent edits to different fields of the same node", () => {
    const left = new Y.Doc();
    addNode(left, square, "a");
    const right = new Y.Doc();
    Y.applyUpdate(right, Y.encodeStateAsUpdate(left));

    updateNode(left, "a", { x: 64 });
    updateNode(right, "a", { width: 128 });
    Y.applyUpdate(right, Y.encodeStateAsUpdate(left));
    Y.applyUpdate(left, Y.encodeStateAsUpdate(right));

    expect(readNodes(left)[0]).toMatchObject({ x: 64, width: 128 });
    expect(readNodes(right)).toEqual(readNodes(left));
  });

  it("skips malformed remote data and keeps nodes missing from the order", () => {
    const doc = new Y.Doc();
    const nodes = doc.getMap<Y.Map<unknown>>(NODES);
    doc.transact(() => {
      nodes.set("bad-type", new Y.Map<unknown>([["type", "star"]]));
      nodes.set("bad-size", new Y.Map<unknown>(Object.entries({ ...square, width: -5 })));
      nodes.set("nan", new Y.Map<unknown>(Object.entries({ ...square, x: Number.NaN })));
      nodes.set("unordered", new Y.Map<unknown>(Object.entries(square)));
      doc.getArray<string>(ORDER).push(["ghost"]);
    });
    expect(readNodes(doc).map((n) => n.id)).toEqual(["unordered"]);
  });

  it("notifies observers about structural and field changes", () => {
    const doc = new Y.Doc();
    const listener = vi.fn();
    const stop = observeNodes(doc, listener);
    addNode(doc, square, "a");
    updateNode(doc, "a", { x: 16 });
    expect(listener).toHaveBeenCalled();
    const calls = listener.mock.calls.length;
    stop();
    updateNode(doc, "a", { x: 32 });
    expect(listener).toHaveBeenCalledTimes(calls);
  });
});
