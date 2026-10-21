import { seededRandom } from "@shared/testing";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  addNode,
  deleteNode,
  geometryOf,
  MAX_TEXT_LENGTH,
  NODES,
  NodeReader,
  ORDER,
  observeNodes,
  positionOf,
  readNodes,
  type StyledNode,
  setOrder,
  updateNode,
  updateNodeStyle,
  updateNodeText,
} from "./doc";
import { translateNode } from "./selection";
import { DEFAULT_STYLE } from "./style";

const square = { type: "rect", x: 0, y: 0, width: 32, height: 32 } as const;

describe("canvas document", () => {
  it("adds nodes in z-order and reads them back", () => {
    const doc = new Y.Doc();
    const a = addNode(doc, square, "a");
    const b = addNode(doc, { type: "line", x1: 0, y1: 0, x2: 64, y2: 0 }, "b");
    expect(readNodes(doc)).toEqual([
      { id: a, ...square, style: DEFAULT_STYLE, text: "" },
      { id: b, type: "line", x1: 0, y1: 0, x2: 64, y2: 0, style: DEFAULT_STYLE, text: "" },
    ]);
  });

  // Two server instances converting one page at once both add the nodes a
  // step makes (shared/page-schema.ts: the same ids); merged, the z-order
  // lists them twice.
  it("reads a node the z-order lists twice once, where it comes first", () => {
    const stored = new Y.Doc();
    addNode(stored, square, "a");
    addNode(stored, square, "b");
    const replicas = [0, 1].map(() => {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(stored));
      doc.transact(() => {
        doc.getMap<Y.Map<unknown>>(NODES).set("n", new Y.Map(Object.entries(square)));
        doc.getArray<string>(ORDER).insert(1, ["n"]);
      });
      return doc;
    });
    const [one, two] = replicas as [Y.Doc, Y.Doc];
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two));
    expect(one.getArray(ORDER).toArray()).toEqual(["a", "n", "n", "b"]);
    expect(readNodes(one).map((node) => node.id)).toEqual(["a", "n", "b"]);
    expect(new NodeReader(one).read().map((node) => node.id)).toEqual(["a", "n", "b"]);
    // Deleted, it goes from both places.
    deleteNode(one, "n");
    expect(one.getArray(ORDER).toArray()).toEqual(["a", "b"]);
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

  it("notifies observers once per transaction, after it", () => {
    const doc = new Y.Doc();
    const seen: string[][] = [];
    const listener = vi.fn(() => seen.push(readNodes(doc).map((node) => node.id)));
    const stop = observeNodes(doc, listener);
    // A new node changes both the nodes and the z-order.
    addNode(doc, square, "a");
    expect(listener).toHaveBeenCalledOnce();
    expect(seen).toEqual([["a"]]);
    // Nested transactions: once, when the outermost one ends.
    doc.transact(() => {
      addNode(doc, square, "b");
      doc.transact(() => updateNode(doc, "a", { x: 16 }));
      deleteNode(doc, "b");
      expect(listener).toHaveBeenCalledOnce();
    });
    expect(listener).toHaveBeenCalledTimes(2);
    // The z-order alone, and a field deep in a node.
    setOrder(doc, ["a"]);
    updateNodeStyle(doc, "a", { fillStyle: "hatch" });
    expect(listener).toHaveBeenCalledTimes(4);
    // Remote updates too.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    addNode(other, square, "c");
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
    expect(listener).toHaveBeenCalledTimes(5);
    expect(seen.at(-1)).toEqual(["a", "c"]);
    stop();
    addNode(doc, square, "d");
    expect(listener).toHaveBeenCalledTimes(5);
  });

  it("ignores changes outside the canvas content", () => {
    const doc = new Y.Doc();
    const listener = vi.fn();
    const stop = observeNodes(doc, listener);
    doc.getMap("meta").set("title", "Page 1");
    doc.transact(() => {});
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  it("reads again only the nodes that changed, as readNodes reads them", () => {
    const doc = new Y.Doc();
    const reader = new NodeReader(doc);
    const reads: StyledNode[][] = [];
    const stop = observeNodes(doc, (transaction) => {
      reader.forget(transaction);
      reads.push(reader.read());
    });
    const other = new Y.Doc();
    const undo = new Y.UndoManager([doc.getMap(NODES), doc.getArray(ORDER)]);
    const next = seededRandom(3);
    const ids = ["a", "b", "c", "d", "e"];
    const pick = () => ids[Math.floor(next() * ids.length)] as string;
    let before = reader.read();
    for (let step = 0; step < 400; step++) {
      const id = pick();
      switch (Math.floor(next() * 9)) {
        case 0:
          addNode(doc, { ...square, x: step }, id);
          break;
        case 1:
          deleteNode(doc, id);
          break;
        case 2:
          updateNode(doc, id, { x: Math.round(next() * 10) * 16 });
          break;
        case 3:
          updateNodeStyle(doc, id, { strokeWidth: 1 + Math.floor(next() * 4) });
          break;
        case 4:
          updateNodeText(doc, id, `t${step}`);
          break;
        case 5:
          setOrder(
            doc,
            [...ids].sort(() => next() - 0.5),
          );
          break;
        case 6:
          // Read in the middle of a transaction (the editor does so), also
          // a node made in it and changed after the read.
          doc.transact(() => {
            updateNode(doc, id, { y: step });
            addNode(doc, square, `m${step}`);
            expect(reader.read()).toEqual(readNodes(doc));
            updateNode(doc, `m${step}`, { x: step });
            updateNodeStyle(doc, pick(), { fillStyle: "hatch" });
          });
          break;
        case 7:
          // Someone else's edit, and ours sent to them.
          Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
          updateNode(other, id, { width: 48 + step });
          Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
          break;
        default:
          undo.undo();
      }
      const after = reader.read();
      expect(after).toEqual(readNodes(doc));
      // Unchanged nodes are the same objects as before.
      const old = new Map(before.map((node) => [node.id, node]));
      const fresh = readNodes(doc);
      after.forEach((node, i) => {
        const was = old.get(node.id);
        if (was && JSON.stringify(was) === JSON.stringify(fresh[i])) {
          expect(node).toBe(was);
        }
      });
      before = after;
    }
    expect(reads.length).toBeGreaterThan(100);
    stop();
  });

  it("stores styles with new nodes and updates them field by field", () => {
    const doc = new Y.Doc();
    addNode(doc, { ...square, style: { strokeColor: "#ef4444", shadow: true } }, "a");
    expect(readNodes(doc)[0]?.style).toEqual({
      ...DEFAULT_STYLE,
      strokeColor: "#ef4444",
      shadow: true,
    });
    updateNodeStyle(doc, "a", { fillStyle: "hatch", x: 99 } as never);
    const node = readNodes(doc)[0];
    expect(node?.style.fillStyle).toBe("hatch");
    expect(node).toMatchObject({ x: 0 });
  });

  it("gives nodes without style fields the default look and drops bad values", () => {
    const doc = new Y.Doc();
    const nodes = doc.getMap<Y.Map<unknown>>(NODES);
    nodes.set("old", new Y.Map<unknown>(Object.entries(square)));
    nodes.set(
      "bad",
      new Y.Map<unknown>(Object.entries({ ...square, strokeColor: "red", strokeWidth: 500 })),
    );
    const [old, bad] = readNodes(doc);
    expect(old?.style).toEqual(DEFAULT_STYLE);
    expect(bad?.style).toMatchObject({ strokeColor: "ink", strokeWidth: 16 });
  });

  it("stores labels, caps their length and tolerates bad values", () => {
    const doc = new Y.Doc();
    addNode(doc, { ...square, text: "API gateway" }, "a");
    expect(readNodes(doc)[0]?.text).toBe("API gateway");
    updateNodeText(doc, "a", "x".repeat(MAX_TEXT_LENGTH + 10));
    expect(readNodes(doc)[0]?.text).toHaveLength(MAX_TEXT_LENGTH);
    doc.getMap<Y.Map<unknown>>(NODES).get("a")?.set("text", 42);
    expect(readNodes(doc)[0]?.text).toBe("");
  });

  it("rewrites the z-order and drops stale entries", () => {
    const doc = new Y.Doc();
    addNode(doc, square, "a");
    addNode(doc, square, "b");
    doc.getArray<string>(ORDER).push(["ghost", "a"]);
    setOrder(doc, ["b", "a"]);
    expect(readNodes(doc).map((n) => n.id)).toEqual(["b", "a"]);
    expect(doc.getArray(ORDER).toArray()).toEqual(["b", "a"]);
  });

  it("stores bend points and skips malformed ones", () => {
    const doc = new Y.Doc();
    const line = { type: "line", x1: 0, y1: 0, x2: 96, y2: 64 } as const;
    addNode(doc, { ...line, points: [{ x: 96, y: 0 }] }, "l");
    expect(readNodes(doc)[0]).toMatchObject({ points: [{ x: 96, y: 0 }] });
    updateNode(doc, "l", { points: [] });
    expect(readNodes(doc)[0]).not.toHaveProperty("points");
    doc
      .getMap<Y.Map<unknown>>(NODES)
      .get("l")
      ?.set("points", [{ x: 1, y: 2 }, { x: "a" }, null, 7]);
    expect(readNodes(doc)[0]).toMatchObject({ points: [{ x: 1, y: 2 }] });
  });

  it("stores where a line's label was dragged, clamped", () => {
    const doc = new Y.Doc();
    addNode(
      doc,
      { type: "line", x1: 0, y1: 0, x2: 96, y2: 0, labelT: 0.25, labelOffset: -12 },
      "l",
    );
    expect(readNodes(doc)[0]).toMatchObject({ labelT: 0.25, labelOffset: -12 });
    updateNode(doc, "l", { labelT: 7 });
    expect(readNodes(doc)[0]).toMatchObject({ labelT: 1 });
  });

  it("stores placed runs of a line (channels), dropping bad values", () => {
    const doc = new Y.Doc();
    addNode(doc, { type: "line", x1: 0, y1: 0, x2: 96, y2: 0, channels: { x: 0.3 } }, "l");
    expect(readNodes(doc)[0]).toMatchObject({ channels: { x: 0.3 } });
    updateNode(doc, "l", { channels: { x: 99, y: 0.5 } });
    expect(readNodes(doc)[0]).toMatchObject({ channels: { x: 5, y: 0.5 } });
    updateNode(doc, "l", { channels: null });
    expect(readNodes(doc)[0]).not.toHaveProperty("channels");
    doc.getMap<Y.Map<unknown>>(NODES).get("l")?.set("channels", { x: "a" });
    expect(readNodes(doc)[0]).not.toHaveProperty("channels");
  });

  it("stores a shape's icons: asset ids, no repeats, capped", () => {
    const doc = new Y.Doc();
    const a = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const b = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
    addNode(doc, { type: "rect", x: 0, y: 0, width: 96, height: 64, icons: [a, b] }, "r");
    expect(readNodes(doc)[0]).toMatchObject({ icons: [a, b] });
    updateNode(doc, "r", { icons: [a, a, "nope", 7, b] as string[] });
    expect(readNodes(doc)[0]).toMatchObject({ icons: [a, b] });
    updateNode(doc, "r", { icons: [] });
    expect(readNodes(doc)[0]).not.toHaveProperty("icons");
  });

  it("stores frames (with clip) and which frame a node is in", () => {
    const doc = new Y.Doc();
    addNode(doc, { type: "frame", x: 0, y: 0, width: 400, height: 300, clip: false }, "f");
    addNode(doc, { type: "rect", x: 16, y: 16, width: 96, height: 64, parent: "f" }, "r");
    const [frame, rect] = readNodes(doc);
    expect(frame).toMatchObject({ type: "frame", clip: false });
    expect(rect).toMatchObject({ parent: "f" });
    updateNode(doc, "r", { parent: null });
    expect(readNodes(doc)[1]).not.toHaveProperty("parent");
    updateNode(doc, "r", { parent: "r" }); // itself: ignored
    expect(readNodes(doc)[1]).not.toHaveProperty("parent");
    updateNode(doc, "r", { clip: true }); // only frames clip
    expect(readNodes(doc)[1]).not.toHaveProperty("clip");
  });

  it("reads frames without a type (an old stored one is left out)", () => {
    const doc = new Y.Doc();
    addNode(doc, { type: "frame", x: 0, y: 0, width: 400, height: 300 }, "f");
    doc.getMap<Y.Map<unknown>>(NODES).get("f")?.set("frameType", "sequence");
    expect(readNodes(doc)[0]).not.toHaveProperty("frameType");
  });

  it("stores a diagram's scale, within its bounds; 1 is left out", () => {
    const doc = new Y.Doc();
    const box = { x: 0, y: 0, width: 400, height: 300 };
    addNode(doc, { type: "sequence", ...box, scale: 2 }, "q");
    addNode(doc, { type: "mindmap", ...box, scale: 9 }, "m");
    addNode(doc, { type: "sequence", ...box, scale: 1 }, "one");
    addNode(doc, { type: "rect", ...box, scale: 2 }, "r");
    const nodes = new Map(readNodes(doc).map((node) => [node.id, node]));
    expect(nodes.get("q")).toMatchObject({ scale: 2 });
    expect(nodes.get("m")).toMatchObject({ scale: 4 });
    expect(nodes.get("one")).not.toHaveProperty("scale");
    // Only diagrams scale.
    expect(nodes.get("r")).not.toHaveProperty("scale");
  });

  it("writes back only geometry from a drag's snapshot, keeping others' changes", () => {
    const doc = new Y.Doc();
    const before = "11111111-1111-4111-8111-111111111111";
    const after = "22222222-2222-4222-8222-222222222222";
    addNode(doc, { type: "rect", x: 0, y: 0, width: 100, height: 100, icons: [before] }, "block");
    const dragStart = readNodes(doc)[0] as StyledNode;
    // Someone else changes the icons while the block is being dragged.
    updateNode(doc, "block", { icons: [after] });
    updateNode(doc, "block", geometryOf(translateNode(dragStart, 100, 0)));
    expect(readNodes(doc)[0]).toMatchObject({ icons: [after], x: 100 });
  });

  it("moves keep a size another client set after the move began", () => {
    const doc = new Y.Doc();
    addNode(doc, { type: "rect", x: 0, y: 0, width: 100, height: 100 }, "block");
    const dragStart = readNodes(doc)[0] as StyledNode;
    // Someone else resizes the block while it is being dragged.
    updateNode(doc, "block", { width: 320, height: 240 });
    updateNode(doc, "block", positionOf(translateNode(dragStart, 100, 100)));
    expect(readNodes(doc)[0]).toMatchObject({ x: 100, y: 100, width: 320, height: 240 });
  });

  it("moves along one axis leave the other as others have it", () => {
    const doc = new Y.Doc();
    addNode(doc, { type: "rect", x: 0, y: 0, width: 100, height: 100 }, "block");
    addNode(doc, { type: "line", x1: 0, y1: 0, x2: 96, y2: 0 }, "line");
    const [block, line] = readNodes(doc) as StyledNode[];
    updateNode(doc, "block", { y: 64 });
    updateNode(doc, "line", { y1: 32, y2: 32 });
    updateNode(doc, "block", positionOf(translateNode(block as StyledNode, 48, 0), { x: true }));
    updateNode(doc, "line", positionOf(translateNode(line as StyledNode, 48, 0), { x: true }));
    expect(readNodes(doc)).toMatchObject([
      { x: 48, y: 64, width: 100, height: 100 },
      { x1: 48, y1: 32, x2: 144, y2: 32 },
    ]);
    expect(positionOf(block as StyledNode, { y: true })).toEqual({ y: 0 });
    expect(positionOf(line as StyledNode, { y: true })).toEqual({ y1: 0, y2: 0 });
  });

  it("moves take a block's position and a line's ends and bends, nothing else", () => {
    const box = { type: "rect" as const, x: 16, y: 32, width: 160, height: 96 };
    expect(positionOf({ id: "r", ...box })).toEqual({ x: 16, y: 32 });
    const line = {
      id: "l",
      type: "line" as const,
      x1: 0,
      y1: 0,
      x2: 96,
      y2: 64,
      points: [{ x: 96, y: 0 }],
      startBinding: { nodeId: "a", side: "right" as const },
      endBinding: { nodeId: "b", side: null },
      channels: { x: 0.5 },
    };
    expect(positionOf(line)).toEqual({ x1: 0, y1: 0, x2: 96, y2: 64, points: [{ x: 96, y: 0 }] });
    // An orthogonal route is computed, not the user's bends.
    expect(positionOf({ ...line, style: { ...DEFAULT_STYLE, routing: "orthogonal" } })).toEqual({
      x1: 0,
      y1: 0,
      x2: 96,
      y2: 64,
    });
  });

  it("takes only the box of shapes and the ends and bends of lines", () => {
    const doc = new Y.Doc();
    const box = { x: 0, y: 0, width: 160, height: 96 };
    for (const type of ["sequence", "mindmap", "datamodel", "sticker", "lanes", "steps"] as const) {
      addNode(doc, { type, ...box, parent: "f" }, type);
    }
    addNode(
      doc,
      {
        type: "shape",
        kind: "database",
        ...box,
        icons: ["11111111-1111-4111-8111-111111111111"],
        ports: [{ id: "p", side: "top", t: 0.5 }],
        ref: "other",
        step: "1",
        parent: "f",
        rich: [{ runs: [{ text: "Б" }] }],
        text: "Б",
      },
      "block",
    );
    const line = {
      type: "line" as const,
      x1: 0,
      y1: 0,
      x2: 96,
      y2: 64,
      points: [{ x: 96, y: 0 }],
      startBinding: { nodeId: "a", side: "right" as const },
      endBinding: { nodeId: "b", side: null },
      labelT: 0.25,
      channels: { x: 0.5 },
      step: "2",
    };
    addNode(doc, line, "bent");
    addNode(doc, { ...line, style: { routing: "orthogonal" } }, "routed");
    const keys = Object.fromEntries(
      readNodes(doc).map((node) => [node.id, Object.keys(geometryOf(node)).sort()]),
    );
    const boxKeys = ["height", "width", "x", "y"];
    expect(keys).toEqual({
      sequence: boxKeys,
      mindmap: boxKeys,
      datamodel: boxKeys,
      sticker: boxKeys,
      lanes: boxKeys,
      steps: boxKeys,
      block: boxKeys,
      bent: ["points", "x1", "x2", "y1", "y2"],
      // An orthogonal route is computed, not the user's bends.
      routed: ["x1", "x2", "y1", "y2"],
    });
  });

  it("does not rewrite structured values equal to the stored ones", () => {
    const doc = new Y.Doc();
    addNode(doc, { type: "line", x1: 0, y1: 0, x2: 96, y2: 64, points: [{ x: 96, y: 0 }] }, "l");
    const updates = vi.fn();
    doc.on("update", updates);
    const patch = () => ({
      points: [{ x: 96, y: 16 }],
      startBinding: { nodeId: "a", side: null },
    });
    updateNode(doc, "l", patch());
    expect(updates).toHaveBeenCalledOnce();
    updateNode(doc, "l", patch());
    expect(updates).toHaveBeenCalledOnce();
  });
});

describe("bundle document lifecycle", () => {
  const makeBundle = () => {
    const doc = new Y.Doc();
    addNode(
      doc,
      {
        ...square,
        bundle: { mode: "tree", groupBy: "contour", edgeIds: ["one", "two"], autoCollect: true },
        bundleSuggestionDismissed: true,
      },
      "source",
    );
    for (const id of ["a", "b", "c"]) addNode(doc, square, id);
    for (const [id, to] of [
      ["one", "a"],
      ["two", "b"],
    ])
      addNode(
        doc,
        {
          type: "line",
          x1: 0,
          y1: 0,
          x2: 100,
          y2: 100,
          startBinding: { nodeId: "source", side: null },
          endBinding: { nodeId: to as string, side: null },
          points: [{ x: 20, y: 30 }],
          channels: { x: 0.2 },
        },
        id,
      );
    return doc;
  };

  it("persists dismissed suggestions and appends newly created edges", () => {
    const doc = makeBundle();
    addNode(
      doc,
      {
        type: "line",
        x1: 0,
        y1: 0,
        x2: 100,
        y2: 100,
        startBinding: { nodeId: "source", side: null },
        endBinding: { nodeId: "c", side: null },
      },
      "three",
    );
    expect(readNodes(doc).find((node) => node.id === "source")).toMatchObject({
      bundleSuggestionDismissed: true,
      bundle: { edgeIds: ["one", "two", "three"] },
    });
  });

  it("dissolves a singleton and restores it atomically on undo", () => {
    const doc = makeBundle();
    const undo = new Y.UndoManager([doc.getMap(NODES), doc.getArray(ORDER)]);
    const before = readNodes(doc).find((node) => node.id === "one");
    deleteNode(doc, "two");
    const source = readNodes(doc).find((node) => node.id === "source");
    expect(source && source.type !== "line" && source.bundle).toBeUndefined();
    expect(readNodes(doc).find((node) => node.id === "one")).toEqual(before);
    undo.undo();
    expect(readNodes(doc).find((node) => node.id === "source")).toMatchObject({
      bundle: { edgeIds: ["one", "two"] },
    });
    expect(readNodes(doc).find((node) => node.id === "two")).toBeDefined();
  });
});
