import { describe, expect, it } from "vitest";
import { bundleRoutes, LANE, parseBundle } from "./bundle";
import type { StyledNode } from "./doc";
import { frameTree } from "./frames";
import { DEFAULT_STYLE } from "./style";

const block = (id: string, x: number, y: number, extra: Partial<StyledNode> = {}): StyledNode =>
  ({
    id,
    type: "rect",
    x,
    y,
    width: 96,
    height: 48,
    style: DEFAULT_STYLE,
    text: id,
    ...extra,
  }) as StyledNode;
const frame = (id: string, x: number, y: number): StyledNode =>
  ({
    id,
    type: "frame",
    x,
    y,
    width: 400,
    height: 300,
    style: DEFAULT_STYLE,
    text: id,
  }) as StyledNode;
const line = (id: string, from: string, to: string): StyledNode =>
  ({
    id,
    type: "line",
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
    startBinding: { nodeId: from, side: null },
    endBinding: { nodeId: to, side: null },
    style: DEFAULT_STYLE,
    text: "",
  }) as StyledNode;

const nodes = (mode: "tree" | "metro") => [
  block("kafka", 0, 200, { bundle: { mode, groupBy: "contour" } } as Partial<StyledNode>),
  frame("pay", 400, 0),
  frame("dwh", 400, 400),
  block("billing", 450, 40, { parent: "pay" } as Partial<StyledNode>),
  block("notify", 450, 140, { parent: "pay" } as Partial<StyledNode>),
  block("loader", 450, 440, { parent: "dwh" } as Partial<StyledNode>),
  line("l1", "kafka", "billing"),
  line("l2", "kafka", "notify"),
  line("l3", "loader", "kafka"),
];

describe("parseBundle", () => {
  it("defaults to metro by contour", () => {
    expect(parseBundle({})).toEqual({ mode: "metro", groupBy: "contour" });
    expect(parseBundle(null)).toBeNull();
  });
});

describe("bundleRoutes", () => {
  it("leaves out links whose other block is gone", () => {
    // Deleted by someone else while a line to it was drawn.
    const list = [
      ...nodes("tree").filter((node) => node.id !== "notify"),
      line("l4", "x", "kafka"),
    ];
    const result = bundleRoutes(list, frameTree(list));
    expect(result.sizes.get("kafka")).toBe(2);
    expect([...result.lines.keys()].sort()).toEqual(["l1", "l3"]);
  });

  it("runs a tree's trunk to a fork and a branch to each frame", () => {
    const list = nodes("tree");
    const result = bundleRoutes(list, frameTree(list));
    const trunks = result.trunks.get("kafka") ?? [];
    expect(trunks.map((trunk) => trunk.count)).toEqual([3, 2, 1]);
    // The trunk leaves the source's right side.
    expect(trunks[0]?.points[0]).toEqual({ x: 96, y: 224 });
    // Each link starts where it leaves its branch and ends at its block.
    const l1 = result.lines.get("l1");
    expect(l1?.x2).toBe(450);
    expect(l1?.y2).toBe(64);
    // A link into the source runs the other way.
    const l3 = result.lines.get("l3");
    expect(l3?.x1).toBe(450);
    expect(result.casing.size).toBe(0);
  });

  it("keeps every metro link in its own lane", () => {
    const list = nodes("metro");
    const result = bundleRoutes(list, frameTree(list));
    const starts = ["l1", "l2"].map((id) => result.lines.get(id)?.y1 ?? 0);
    expect(Math.abs((starts[1] ?? 0) - (starts[0] ?? 0))).toBe(LANE);
    expect(result.lines.get("l3")?.y2).toBe(224 + LANE);
    expect(result.casing).toEqual(new Set(["l1", "l2", "l3"]));
    expect(result.sizes.get("kafka")).toBe(3);
  });
});
