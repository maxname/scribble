import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { bundlesOntoLines } from "./page-bundles.ts";
import { pageDoc, pageNodes } from "./page-doc.ts";
import { type MigrationStep, migratePage, pageSchema } from "./page-schema.ts";
import type { RawNode } from "./preview.ts";

const steps: MigrationStep[] = [{ to: 1, name: "bundles onto their lines", run: bundlesOntoLines }];

const block = (id: string, extra: Record<string, unknown> = {}): RawNode => ({
  id,
  type: "rect",
  x: 0,
  y: 0,
  width: 96,
  height: 48,
  ...extra,
});
const line = (id: string, from: string | null, to: string | null): RawNode => ({
  id,
  type: "line",
  x1: 0,
  y1: 0,
  x2: 100,
  y2: 0,
  ...(from && { startBinding: { nodeId: from, side: null } }),
  ...(to && { endBinding: { nodeId: to, side: null } }),
});

// A page as stored before the conversion, converted.
function converted(nodes: RawNode[]): Map<string, RawNode> {
  const doc = pageDoc(nodes, 0);
  migratePage(doc, { steps });
  expect(pageSchema(doc)).toBe(1);
  return new Map(pageNodes(doc).map((node) => [String(node.id), node]));
}

function replica(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}

describe("bundlesOntoLines", () => {
  it("puts every link of an older page's bundle on its lines, in and out", () => {
    const page = converted([
      block("kafka", { bundle: { mode: "tree", groupBy: "contour" } }),
      block("a"),
      block("b"),
      line("out", "kafka", "a"),
      line("in", "b", "kafka"),
      line("free", "kafka", null),
      line("loop", "kafka", "kafka"),
      line("elsewhere", "a", "b"),
    ]);
    for (const id of ["out", "in", "free"]) expect(page.get(id)?.bundle).toBe("kafka");
    for (const id of ["loop", "elsewhere"]) expect(page.get(id)).not.toHaveProperty("bundle");
    // «Дерево» is the bus, drawn as it was (sharp elbows); new links don't
    // join by themselves (no `autoCollect`).
    expect(page.get("kafka")?.bundle).toEqual({
      mode: "bus",
      groupBy: "contour",
      elbow: "sharp",
      radius: 10,
    });
  });

  it("puts a listed bundle's links on their lines and drops the lists", () => {
    const page = converted([
      block("kafka", {
        bundle: {
          mode: "metro",
          groupBy: "direction",
          edgeIds: ["l1", "l2", "moved", "gone"],
          excludedEdgeIds: ["l3"],
          autoCollect: true,
          elbow: "rounded",
          radius: 12,
          offset: { x: 16, y: -32 },
        },
        bundleSuggestionDismissed: true,
      }),
      block("a"),
      line("l1", "kafka", "a"),
      line("l2", "kafka", "a"),
      line("l3", "kafka", "a"),
      // Listed, but no longer on the block.
      line("moved", "a", "a"),
    ]);
    expect(page.get("l1")?.bundle).toBe("kafka");
    expect(page.get("l2")?.bundle).toBe("kafka");
    for (const id of ["l3", "moved"]) expect(page.get(id)).not.toHaveProperty("bundle");
    expect(page.get("kafka")).not.toHaveProperty("bundleSuggestionDismissed");
    expect(page.get("kafka")?.bundle).toEqual({
      mode: "metro",
      groupBy: "direction",
      elbow: "rounded",
      radius: 12,
      offset: { x: 16, y: -32 },
    });
  });

  it("gives a line on two bundled blocks to the first in z-order; one left is no bundle", () => {
    const page = converted([
      block("first", { bundle: { mode: "tree", groupBy: "contour" } }),
      block("second", {
        bundle: { mode: "metro", groupBy: "contour" },
        bundleSuggestionDismissed: true,
      }),
      block("third", { bundle: { mode: "metro", groupBy: "contour" } }),
      block("x"),
      line("shared", "first", "second"),
      line("own", "first", "x"),
      line("second-own", "second", "x"),
      line("lonely", "third", "x"),
    ]);
    expect(page.get("shared")?.bundle).toBe("first");
    expect(page.get("own")?.bundle).toBe("first");
    // «second» kept one link: no bundle; its closed hint goes (the hint is gone).
    expect(page.get("second-own")).not.toHaveProperty("bundle");
    expect(page.get("second")).toEqual(block("second"));
    expect(page.get("third")).not.toHaveProperty("bundle");
    expect(page.get("lonely")).not.toHaveProperty("bundle");
  });

  it("drops a closed hint's flag (the hint is gone)", () => {
    const page = converted([
      block("a", { bundleSuggestionDismissed: true }),
      block("b"),
      block("c", { bundle: { hintOff: true } }),
    ]);
    expect(page.get("a")).toEqual(block("a"));
    expect(page.get("b")).toEqual(block("b"));
    expect(page.get("c")).toEqual(block("c"));
  });

  it("drops «Собирать автоматически» from a bundle its lines already name", () => {
    const page = converted([
      block("kafka", {
        bundle: {
          mode: "bus",
          groupBy: "contour",
          elbow: "rounded",
          radius: 10,
          autoCollect: true,
        },
      }),
      block("a"),
      { ...line("l1", "kafka", "a"), bundle: "kafka" },
      { ...line("l2", "a", "kafka"), bundle: "kafka" },
      line("l3", "kafka", "a"),
    ]);
    expect(page.get("kafka")?.bundle).toEqual({
      mode: "bus",
      groupBy: "contour",
      elbow: "rounded",
      radius: 10,
    });
    expect(page.get("l3")).not.toHaveProperty("bundle");
  });

  it("leaves a converted page as it is, and finds nothing to do a second time", () => {
    const nodes = [
      block("kafka", { bundle: { mode: "tree", groupBy: "contour", edgeIds: ["l1", "l2"] } }),
      block("hint", {
        bundle: { mode: "metro", groupBy: "contour" },
        bundleSuggestionDismissed: true,
      }),
      block("a"),
      line("l1", "kafka", "a"),
      line("l2", "a", "kafka"),
      line("l3", "kafka", "a"),
      line("h1", "hint", "a"),
    ];
    const doc = pageDoc(nodes, 0);
    migratePage(doc, { steps });
    const once = pageNodes(doc);
    expect(once.filter((node) => node.bundle === "kafka").map((node) => node.id)).toEqual([
      "l1",
      "l2",
    ]);
    // The same step once more (as a later schema): nothing changes.
    const nodesBefore = new Map(
      [...doc.getMap<Y.Map<unknown>>("nodes").entries()].map(([id, map]) => [id, map.toJSON()]),
    );
    migratePage(doc, { steps: [...steps, { ...(steps[0] as MigrationStep), to: 2 }] });
    expect(pageSchema(doc)).toBe(2);
    expect(pageNodes(doc)).toEqual(once);
    for (const [id, map] of doc.getMap<Y.Map<unknown>>("nodes").entries()) {
      expect(map.toJSON()).toEqual(nodesBefore.get(id));
    }
    // A page in the model already (written by this version) stays as it is.
    const current = pageDoc(once, 0);
    migratePage(current, { steps });
    expect(pageNodes(current)).toEqual(once);
  });

  it("gives the same page on two replicas converting at once", () => {
    const stored = pageDoc(
      [
        block("kafka", {
          bundle: { mode: "tree", groupBy: "contour" },
          bundleSuggestionDismissed: true,
        }),
        block("a"),
        block("b"),
        line("l1", "kafka", "a"),
        line("l2", "b", "kafka"),
      ],
      0,
    );
    const [a, b] = [replica(stored), replica(stored)];
    migratePage(a, { steps });
    migratePage(b, { steps });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(pageNodes(a)).toEqual(pageNodes(b));
    const kafka = pageNodes(a).find((node) => node.id === "kafka");
    expect(kafka?.bundle).toMatchObject({ mode: "bus" });
    expect(kafka?.bundle).not.toHaveProperty("hintOff");
    expect(
      pageNodes(a)
        .filter((node) => node.bundle === "kafka")
        .map((node) => node.id),
    ).toEqual(["l1", "l2"]);
    expect(migratePage(a, { steps })).toBe(false);
  });
});
