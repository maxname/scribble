import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { bundleMembers, NEW_BUNDLE } from "./bundle";
import {
  closeBundleHint,
  dissolveBundle,
  gatherBundle,
  leaveBundle,
  takeOutOfBundle,
  updateBundle,
} from "./bundle-doc";
import {
  addNode,
  deleteNode,
  deleteNodes,
  NODES,
  ORDER,
  readNodes,
  type StyledNode,
  tidyBundles,
} from "./doc";

const square = (x: number) => ({ type: "rect", x, y: 0, width: 32, height: 32 }) as const;
const link = (from: string, to: string, bundle?: string) => ({
  type: "line" as const,
  x1: 0,
  y1: 0,
  x2: 100,
  y2: 100,
  startBinding: { nodeId: from, side: null },
  endBinding: { nodeId: to, side: null },
  ...(bundle && { bundle }),
});

// A hub with links to a, b, c; `bundled` of them in its bundle.
function page(bundled: string[], hub: Record<string, unknown> = { ...NEW_BUNDLE }): Y.Doc {
  const doc = new Y.Doc();
  addNode(doc, { ...square(0), bundle: hub as never }, "hub");
  for (const [i, id] of ["a", "b", "c"].entries()) addNode(doc, square(200 + i * 64), id);
  for (const id of ["a", "b", "c"]) {
    addNode(doc, link("hub", id, bundled.includes(id) ? "hub" : undefined), `to-${id}`);
  }
  return doc;
}
const node = (doc: Y.Doc, id: string) => readNodes(doc).find((one) => one.id === id);
const members = (doc: Y.Doc, block = "hub") =>
  bundleMembers(readNodes(doc))
    .get(block)
    ?.map((line) => line.id) ?? [];
const settingsOf = (doc: Y.Doc, id = "hub") => {
  const found = node(doc, id);
  return found && found.type !== "line" ? found.bundle : undefined;
};
const undoOf = (doc: Y.Doc) => new Y.UndoManager([doc.getMap(NODES), doc.getArray(ORDER)]);

describe("membership on the lines", () => {
  it("reads a line's bundle, and adding a line changes nothing else", () => {
    const doc = page(["a", "b"], { ...NEW_BUNDLE, autoCollect: true });
    const before = node(doc, "hub");
    const changed: unknown[] = [];
    doc.on("afterTransaction", (transaction: Y.Transaction) =>
      changed.push(...transaction.changed.keys()),
    );
    addNode(doc, link("hub", "c"), "new");
    expect(changed).not.toContain(doc.getMap(NODES).get("hub"));
    expect(node(doc, "hub")).toEqual(before);
    expect(node(doc, "new")).not.toHaveProperty("bundle");
    expect(node(doc, "to-a")).toMatchObject({ bundle: "hub" });
  });

  it("merges two people gathering different links at once", () => {
    const doc = page(["a"]);
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    gatherBundle(doc, "hub", ["to-b"], NEW_BUNDLE);
    gatherBundle(other, "hub", ["to-c"], NEW_BUNDLE);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    for (const replica of [doc, other]) {
      expect(members(replica)).toEqual(["to-a", "to-b", "to-c"]);
    }
  });
});

describe("gathering and taking out", () => {
  it("gathers lines and writes the settings", () => {
    const doc = page([], {});
    gatherBundle(doc, "hub", ["to-a", "to-b"], { ...NEW_BUNDLE, mode: "metro" });
    expect(members(doc)).toEqual(["to-a", "to-b"]);
    expect(settingsOf(doc)?.mode).toBe("metro");
  });

  it("takes apart the bundle a gathered line leaves with one link", () => {
    const doc = page(["a", "b"]);
    addNode(doc, square(600), "other");
    addNode(doc, link("other", "a"), "o-a");
    // to-b moves to a bundle at b (shared end b): hub keeps one link.
    addNode(doc, link("b", "other"), "b-o");
    gatherBundle(doc, "b", ["to-b", "b-o"], NEW_BUNDLE);
    expect(members(doc, "b")).toEqual(["to-b", "b-o"]);
    expect(members(doc)).toEqual([]);
    expect(node(doc, "to-a")).not.toHaveProperty("bundle");
    expect(settingsOf(doc)).toBeUndefined();
  });

  it("«Вынуть из пучка» keeps a bundle of two or more, dissolves one of one", () => {
    const doc = page(["a", "b", "c"]);
    takeOutOfBundle(doc, ["to-a"]);
    expect(members(doc)).toEqual(["to-b", "to-c"]);
    expect(settingsOf(doc)).toBeDefined();
    const undo = undoOf(doc);
    takeOutOfBundle(doc, ["to-b"]);
    expect(members(doc)).toEqual([]);
    expect(node(doc, "to-c")).not.toHaveProperty("bundle");
    expect(settingsOf(doc)).toBeUndefined();
    // One step back: the bundle as it was.
    undo.undo();
    expect(members(doc)).toEqual(["to-b", "to-c"]);
    expect(settingsOf(doc)).toBeDefined();
  });

  it("leaves a bundle untidied for the gesture to finish", () => {
    const doc = page(["a", "b"]);
    expect(leaveBundle(doc, ["to-a", "to-c"])).toEqual(new Set(["hub"]));
    expect(node(doc, "to-b")).toMatchObject({ bundle: "hub" });
    expect(settingsOf(doc)).toBeDefined();
    tidyBundles(doc, new Set(["hub"]));
    expect(node(doc, "to-b")).not.toHaveProperty("bundle");
  });
});

describe("«Разобрать пучок»", () => {
  it("gives every link its own route back, the hint stays closed, one undo step", () => {
    const doc = page(["a", "b", "c"], { ...NEW_BUNDLE, hintOff: true, mode: "metro" });
    const stored = readNodes(doc).filter((one) => one.type === "line");
    const undo = undoOf(doc);
    dissolveBundle(doc, "hub");
    expect(members(doc)).toEqual([]);
    expect(settingsOf(doc)).toEqual({ ...parseDefaults(), hintOff: true });
    for (const line of stored) {
      expect(node(doc, line.id)).toEqual({ ...line, bundle: undefined } as StyledNode);
    }
    undo.undo();
    expect(members(doc)).toEqual(["to-a", "to-b", "to-c"]);
    expect(settingsOf(doc)?.mode).toBe("metro");
  });
});

// What `{hintOff: true}` reads as.
const parseDefaults = () => ({
  mode: "bus",
  groupBy: "contour",
  elbow: "sharp",
  radius: 10,
  autoCollect: false,
  weighted: false,
});

describe("deleting", () => {
  it("deletes a batch in one go, every z-order entry of it", () => {
    const doc = page([]);
    doc.getArray<string>(ORDER).push(["a"]);
    deleteNodes(doc, ["a", "to-a", "c"]);
    expect(readNodes(doc).map((one) => one.id)).toEqual(["hub", "b", "to-b", "to-c"]);
    expect(doc.getArray<string>(ORDER).toArray()).toEqual(["hub", "b", "to-b", "to-c"]);
  });

  it("takes apart a bundle left with one link, in the same transaction", () => {
    const doc = page(["a", "b"], { ...NEW_BUNDLE, hintOff: true });
    const undo = undoOf(doc);
    let transactions = 0;
    doc.on("afterTransaction", () => transactions++);
    deleteNodes(doc, ["to-b", "b"]);
    expect(transactions).toBe(1);
    expect(node(doc, "to-a")).not.toHaveProperty("bundle");
    expect(settingsOf(doc)).toEqual({ ...parseDefaults(), hintOff: true });
    undo.undo();
    expect(members(doc)).toEqual(["to-a", "to-b"]);
  });

  it("keeps a bundle of two or more", () => {
    const doc = page(["a", "b", "c"]);
    deleteNodes(doc, ["to-c"]);
    expect(members(doc)).toEqual(["to-a", "to-b"]);
  });

  it("leaves bundles as they are for one node deleted on its own (tidied by the next batch)", () => {
    const doc = page(["a", "b"]);
    deleteNode(doc, "to-b");
    expect(node(doc, "to-a")).toMatchObject({ bundle: "hub" });
    tidyBundles(doc, new Set(["hub"]));
    expect(node(doc, "to-a")).not.toHaveProperty("bundle");
  });
});

describe("settings", () => {
  it("are written whole, and the hint's × keeps the rest", () => {
    const doc = page(["a", "b"]);
    updateBundle(doc, "hub", { ...NEW_BUNDLE, offset: { x: 16, y: 32 } });
    expect(settingsOf(doc)?.offset).toEqual({ x: 16, y: 32 });
    closeBundleHint(doc, "hub");
    expect(settingsOf(doc)).toMatchObject({ offset: { x: 16, y: 32 }, hintOff: true });
    closeBundleHint(doc, "a");
    expect(settingsOf(doc, "a")).toEqual({ ...parseDefaults(), hintOff: true });
  });
});
