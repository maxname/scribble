import { describe, expect, it } from "vitest";
import {
  bundleEdges,
  bundleRoutes,
  LANE,
  parseBundle,
  shouldSuggestBundle,
  trunkWidth,
} from "./bundle";
import type { StyledNode } from "./doc";
import { frameTree } from "./frames";
import { lineGaps } from "./jumps";
import { deriveScene } from "./scene";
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
const frame = (id: string, x: number, y: number): StyledNode & { type: "frame" } =>
  ({
    id,
    type: "frame",
    x,
    y,
    width: 400,
    height: 300,
    style: DEFAULT_STYLE,
    text: id,
  }) as StyledNode & { type: "frame" };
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

describe("explicit bundle membership", () => {
  it("bundles only selected outgoing edges, retaining legacy incoming links", () => {
    const list = nodes("metro");
    const source = list[0] as StyledNode;
    if (source.type === "line") throw new Error("source");
    source.bundle = { mode: "metro", groupBy: "contour", edgeIds: ["l1", "l2", "l3"] };
    expect(bundleEdges(list, "kafka", source.bundle).map((edge) => edge.id)).toEqual(["l1", "l2"]);
    expect([...bundleRoutes(list, frameTree(list)).lines.keys()]).toEqual(["l1", "l2"]);
  });

  it("keeps existing unselected links out when automatic collection is enabled", () => {
    const list = [...nodes("metro"), line("l4", "kafka", "loader")];
    const settings = {
      mode: "metro",
      groupBy: "contour",
      edgeIds: ["l1", "l2"],
      autoCollect: true,
      excludedEdgeIds: ["l2"],
    } as const;
    expect(
      bundleEdges(list, "kafka", { ...settings, edgeIds: ["l1"], excludedEdgeIds: ["l2"] }).map(
        (edge) => edge.id,
      ),
    ).toEqual(["l1"]);
  });

  it("does not route a bundle with fewer than two valid members", () => {
    const list = nodes("tree");
    const source = list[0] as StyledNode;
    if (source.type === "line") throw new Error("source");
    source.bundle = { mode: "tree", groupBy: "contour", edgeIds: ["l1", "missing"] };
    const result = bundleRoutes(list, frameTree(list));
    expect(result.lines.size).toBe(0);
    expect(result.trunks.size).toBe(0);
  });

  it("keeps original individual routes and exposes full bus paths for selection", () => {
    const list = nodes("tree");
    const edge = list.find((node) => node.id === "l1");
    if (edge?.type !== "line") throw new Error("edge");
    edge.points = [
      { x: 10, y: 30 },
      { x: 20, y: 30 },
    ];
    edge.channels = { x: 0.25 };
    const original = structuredClone(list);
    const result = bundleRoutes(list, frameTree(list));
    expect(list).toEqual(original);
    expect(result.paths.get("l1")?.[0]).toEqual({ x: 96, y: 224 });
    expect(result.owners.get("l1")).toBe("kafka");
    expect(result.paths.get("l1")?.at(-1)).toEqual({ x: 450, y: 64 });
    expect(trunkWidth(2)).toBe(trunkWidth(200));
  });

  it("validates persisted options and uses a 10px default rounded radius", () => {
    expect(
      parseBundle({ edgeIds: ["a", "a", 4, ""], radius: 900, elbow: "rounded", autoCollect: true }),
    ).toMatchObject({ edgeIds: ["a"], radius: 80, elbow: "rounded", autoCollect: true });
    const list = nodes("tree");
    const source = list[0] as StyledNode;
    if (source.type === "line") throw new Error("source");
    source.bundle = { mode: "tree", groupBy: "contour", elbow: "rounded" };
    const result = bundleRoutes(list, frameTree(list));
    expect(result.radii.get("l1")).toBe(10);
    expect(result.trunks.get("kafka")?.every((trunk) => trunk.radius === 10)).toBe(true);
  });
});

describe("bundle suggestion", () => {
  const crossing = () =>
    [
      block("source", 0, 0),
      block("a", 300, 0),
      block("b", 300, 100),
      block("c", 300, 200),
      { ...line("a-line", "source", "a"), x1: 100, y1: 50, x2: 300, y2: 200 },
      { ...line("b-line", "source", "b"), x1: 100, y1: 100, x2: 300, y2: 0 },
      { ...line("c-line", "source", "c"), x1: 100, y1: 150, x2: 300, y2: 250 },
    ] as StyledNode[];

  it("requires three outgoing links and a crossing between two interiors", () => {
    const list = crossing();
    expect(shouldSuggestBundle(list, list[0] as StyledNode)).toBe(true);
    expect(shouldSuggestBundle(list.slice(0, -1), list[0] as StyledNode)).toBe(false);
    const parallel = list.map((node) => (node.type === "line" ? { ...node, y2: node.y1 } : node));
    expect(shouldSuggestBundle(parallel, parallel[0] as StyledNode)).toBe(false);
  });

  it("does not repeat a dismissed or already collected suggestion", () => {
    const list = crossing();
    const source = list[0] as StyledNode;
    if (source.type === "line") throw new Error("source");
    expect(shouldSuggestBundle(list, { ...source, bundleSuggestionDismissed: true })).toBe(false);
    expect(
      shouldSuggestBundle(list, { ...source, bundle: { mode: "tree", groupBy: "contour" } }),
    ).toBe(false);
  });
});

it("reorders metro lanes after targets exchange vertical positions", () => {
  for (const reversed of [false, true]) {
    const list = nodes("metro").map((node) =>
      node.id === "billing" && node.type !== "line"
        ? { ...node, y: reversed ? 150 : 40 }
        : node.id === "notify" && node.type !== "line"
          ? { ...node, y: reversed ? 40 : 140 }
          : node,
    );
    const bundle = bundleRoutes(list, frameTree(list));
    const routes = list.flatMap((node) =>
      node.type === "line" && bundle.lines.has(node.id)
        ? [{ ...node, ...bundle.lines.get(node.id) }]
        : [],
    );
    expect([...lineGaps(routes).values()].flat()).toHaveLength(0);
  }
});

describe("metro directions and target slots", () => {
  const routed = (list: StyledNode[]) => {
    const result = bundleRoutes(list, frameTree(list));
    return list.map((node) =>
      node.type === "line" && result.lines.has(node.id)
        ? { ...node, ...result.lines.get(node.id) }
        : node,
    );
  };
  for (const direction of ["right", "left", "down", "up"] as const) {
    it(`keeps 5px lanes and avoids crossings going ${direction}`, () => {
      const transform = (node: StyledNode): StyledNode => {
        if (node.type === "line") return node;
        if (direction === "right") return node;
        if (direction === "left") return { ...node, x: -node.x - node.width };
        if (direction === "down")
          return { ...node, x: node.y, y: node.x, width: node.height, height: node.width };
        return {
          ...node,
          x: node.y,
          y: -node.x - node.width,
          width: node.height,
          height: node.width,
        };
      };
      const list = nodes("metro").map(transform);
      const result = bundleRoutes(list, frameTree(list));
      const starts = ["l1", "l2"].map((id) => result.paths.get(id)?.[0]);
      expect(
        Math.hypot(
          (starts[0]?.x ?? 0) - (starts[1]?.x ?? 0),
          (starts[0]?.y ?? 0) - (starts[1]?.y ?? 0),
        ),
      ).toBe(LANE);
      expect(lineGaps(routed(list)).size).toBe(0);
    });
  }
  it("uses independent outward arms when targets surround the source", () => {
    const list: StyledNode[] = [
      block("s", 0, 200, {
        bundle: { mode: "metro", groupBy: "contour", edgeIds: ["l0", "l1", "l2", "l3"] },
      }),
    ];
    [
      [-50, 450],
      [-50, 550],
      [400, 100],
      [200, 0],
    ].forEach(([x, y], i) => {
      list.push(block(`t${i}`, x as number, y as number), line(`l${i}`, "s", `t${i}`));
    });
    const result = bundleRoutes(list, frameTree(list));
    expect(lineGaps(routed(list)).size).toBe(0);
    // The two targets below the source retain separate terminal slots.
    expect(Math.abs((result.lines.get("l0")?.x2 ?? 0) - (result.lines.get("l1")?.x2 ?? 0))).toBe(
      LANE,
    );
    expect(result.lines.get("l0")?.y1).toBe(248);
    expect(result.lines.get("l2")?.x1).toBe(96);
  });
  it("branches by nearest nested container rather than the enclosing frame", () => {
    const list: StyledNode[] = [
      block("s", 0, 200, {
        bundle: { mode: "tree", groupBy: "contour", edgeIds: ["a", "b", "c"] },
      }),
      frame("sheet", 350, 0),
      { ...frame("outer", 380, 0), type: "container", parent: "sheet", width: 600, height: 700 },
      { ...frame("inner", 500, 0), type: "container", parent: "outer", width: 240 },
      block("t1", 540, 40, { parent: "inner" }),
      block("t2", 540, 140, { parent: "inner" }),
      block("t3", 450, 440, { parent: "outer" }),
      line("a", "s", "t1"),
      line("b", "s", "t2"),
      line("c", "s", "t3"),
    ];
    const result = bundleRoutes(list, frameTree(list));
    expect(result.trunks.get("s")?.map((trunk) => trunk.count)).toEqual([3, 2, 1]);
    expect(result.lines.get("a")?.x1).toBe(476);
  });
});

it("a bus has one width while dissolving restores each stored link style", () => {
  const list = nodes("tree");
  for (const node of list)
    if (node.type === "line") {
      node.style = { ...node.style, strokeWidth: node.id === "l1" ? 6 : 1 };
    }
  const bundled = deriveScene(list);
  expect(
    bundled.nodes.filter((node) => node.type === "line").map((node) => node.style.strokeWidth),
  ).toEqual([6, 6, 6]);
  const dissolved = deriveScene(
    list.map((node) => (node.type === "line" ? node : { ...node, bundle: undefined })),
  );
  expect(
    dissolved.nodes.filter((node) => node.type === "line").map((node) => node.style.strokeWidth),
  ).toEqual([6, 1, 1]);
});

it("validates and bounds a stored trunk offset", () => {
  expect(parseBundle({ offset: { x: 48, y: -32 } })?.offset).toEqual({ x: 48, y: -32 });
  expect(parseBundle({ offset: { x: Number.POSITIVE_INFINITY, y: 4 } })?.offset).toBeUndefined();
  expect(parseBundle({ offset: { x: 1e9, y: -1e9 } })?.offset).toEqual({ x: 100000, y: -100000 });
});

for (const mode of ["tree", "metro"] as const) {
  it(`${mode} shifts its trunk while retaining endpoints and original routes`, () => {
    const list = nodes(mode);
    const before = bundleRoutes(list, frameTree(list));
    const source = list[0];
    if (!source || source.type === "line" || !source.bundle) throw new Error("source");
    const settings = source.bundle;
    const moved = list.map((node) =>
      node.id === source.id
        ? { ...source, bundle: { ...settings, offset: { x: 64, y: 48 } } }
        : node,
    );
    const after = bundleRoutes(moved, frameTree(moved));
    expect(after.handles.get(source.id)).toEqual({
      x: (before.handles.get(source.id)?.x ?? 0) + 64,
      y: (before.handles.get(source.id)?.y ?? 0) + 48,
    });
    for (const [id, path] of before.paths) {
      const shifted = after.paths.get(id);
      expect(shifted?.[0]).toEqual(path[0]);
      expect(shifted?.at(-1)).toEqual(path.at(-1));
      expect(shifted).not.toEqual(path);
      // Every segment stays orthogonal, including the new source lead.
      for (let i = 1; i < (shifted?.length ?? 0); i++)
        expect(
          shifted?.[i]?.x === shifted?.[i - 1]?.x || shifted?.[i]?.y === shifted?.[i - 1]?.y,
        ).toBe(true);
    }
    expect(moved.filter((node) => node.type === "line")).toEqual(
      list.filter((node) => node.type === "line"),
    );
    const restored = deriveScene(
      moved.map((node) => (node.type === "line" ? node : { ...node, bundle: undefined })),
    );
    const baseline = deriveScene(
      list.map((node) => (node.type === "line" ? node : { ...node, bundle: undefined })),
    );
    expect(restored.nodes).toEqual(baseline.nodes);
  });
}
