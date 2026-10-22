import { seededRandom } from "@shared/testing";
import { describe, expect, it } from "vitest";
import {
  anyCross,
  bundleAt,
  bundleBand,
  bundleChip,
  bundledLine,
  bundleHeading,
  bundleMembers,
  bundleRoutes,
  bundleSelection,
  bundleSummary,
  bundleWay,
  gatherSettings,
  gatherTarget,
  LANE,
  linkBundle,
  memberOf,
  movedOffset,
  NEW_BUNDLE,
  parseBundle,
  parseBundleRef,
  pickLink,
  roundJunctions,
  weightedWidth,
  wholeBundle,
} from "./bundle";
import { resolveConnectors } from "./connectors";
import { captionsBelow, containerTagBox } from "./container";
import type { StyledNode } from "./doc";
import { frameTree } from "./frames";
import { distanceToSegment, linePath, type Point } from "./geometry";
import { lineGaps } from "./jumps";
import { roundedPolyline } from "./outline";
import { deriveScene } from "./scene";
import { DEFAULT_STYLE } from "./style";
import { drawnGaps, forksThroughSpine, randomScene, squareJoins } from "./testing";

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
const line = (id: string, from: string | null, to: string | null, bundle?: string): StyledNode =>
  ({
    id,
    type: "line",
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
    startBinding: from ? { nodeId: from, side: null } : null,
    endBinding: to ? { nodeId: to, side: null } : null,
    style: DEFAULT_STYLE,
    text: "",
    ...(bundle && { bundle }),
  }) as StyledNode;
const settings = (mode: "bus" | "metro") => ({ ...NEW_BUNDLE, mode, elbow: "sharp" as const });
const byIdOf = (list: readonly StyledNode[]) => new Map(list.map((node) => [node.id, node]));
// The list with the fields of the nodes `ids` changed.
const patched = (list: readonly StyledNode[], ids: string | string[], patch: object) =>
  list.map((node) =>
    [ids].flat().includes(node.id) ? ({ ...node, ...patch } as StyledNode) : node,
  );
const routesOf = (list: StyledNode[]) => bundleRoutes(list, frameTree(list));

// Kafka with two links out to the «pay» frame and one in from «dwh».
const nodes = (mode: "bus" | "metro") => [
  block("kafka", 0, 200, { bundle: settings(mode) }),
  frame("pay", 400, 0),
  frame("dwh", 400, 400),
  block("billing", 450, 40, { parent: "pay" }),
  block("notify", 450, 140, { parent: "pay" }),
  block("loader", 450, 440, { parent: "dwh" }),
  line("l1", "kafka", "billing", "kafka"),
  line("l2", "kafka", "notify", "kafka"),
  line("l3", "loader", "kafka", "kafka"),
];

describe("parseBundle", () => {
  it("reads what is missing as older pages drew it, a «tree» as the bus", () => {
    expect(parseBundle({})).toEqual({
      mode: "bus",
      groupBy: "contour",
      elbow: "sharp",
      radius: 10,
      weighted: false,
    });
    expect(parseBundle({ mode: "tree" })?.mode).toBe("bus");
    expect(parseBundle({ mode: "metro" })?.mode).toBe("metro");
    expect(parseBundle(null)).toBeNull();
    expect(parseBundle("kafka")).toBeNull();
  });

  it("leaves membership lists of older versions unread and bounds what it keeps", () => {
    const parsed = parseBundle({
      edgeIds: ["a"],
      excludedEdgeIds: ["b"],
      radius: 900,
      elbow: "rounded",
      // «Собирать автоматически» of the removed setting: not read.
      autoCollect: true,
      // The closed hint's flag of the hint that is gone: not read.
      hintOff: true,
      offset: { x: 1e9, y: -32 },
    });
    expect(parsed).toEqual({
      mode: "bus",
      groupBy: "contour",
      elbow: "rounded",
      radius: 80,
      weighted: false,
      offset: { x: 100000, y: -32 },
    });
    expect(parseBundle({ offset: { x: Number.POSITIVE_INFINITY, y: 4 } })?.offset).toBeUndefined();
  });

  it("reads a line's field as a block id", () => {
    expect(parseBundleRef("kafka")).toBe("kafka");
    expect(parseBundleRef("")).toBeNull();
    expect(parseBundleRef({ mode: "bus" })).toBeNull();
  });
});

describe("membership", () => {
  const types: Record<string, string> = { a: "rect", b: "shape", f: "frame", s: "sticker" };
  const typeOf = (id: string) => types[id];

  it("is the named block at one end, the other end on another node — in or out", () => {
    expect(memberOf("a", "a", "b", typeOf)).toBe("a");
    expect(memberOf("a", "b", "a", typeOf)).toBe("a");
    // Into a frame is a link too; the block names its own end only.
    expect(memberOf("a", "a", "f", typeOf)).toBe("a");
    expect(memberOf("b", "a", "f", typeOf)).toBeNull();
  });

  it("is nothing for a free end, a loop, a sticker, a gone node or a frame to gather at", () => {
    expect(memberOf("a", "a", null, typeOf)).toBeNull();
    expect(memberOf("a", "a", "a", typeOf)).toBeNull();
    expect(memberOf("a", "a", "s", typeOf)).toBeNull();
    expect(memberOf("a", "a", "gone", typeOf)).toBeNull();
    expect(memberOf("f", "f", "a", typeOf)).toBeNull();
  });

  it("lists every bundle's links in z-order, incoming ones too (R5)", () => {
    const list = nodes("bus");
    const members = bundleMembers(list);
    expect(members.get("kafka")?.map((node) => node.id)).toEqual(["l1", "l2", "l3"]);
  });
});

describe("bundleRoutes", () => {
  it("leaves out links whose other block is gone, and a bundle of one", () => {
    const list = [...nodes("bus").filter((node) => node.id !== "notify"), line("l4", "x", "kafka")];
    const result = routesOf(list);
    expect(result.bundles.get("kafka")?.members).toEqual(["l1", "l3"]);
    expect([...result.lines.keys()].sort()).toEqual(["l1", "l3"]);
    const alone = list.filter((node) => node.id !== "l3" && node.id !== "loader");
    expect(routesOf(alone).bundles.size).toBe(0);
    expect(routesOf(alone).lines.size).toBe(0);
  });

  it("runs a bus's trunk to a fork and a branch to each frame, drawn once by its block", () => {
    const result = routesOf(nodes("bus"));
    const bus = result.bundles.get("kafka")?.bus;
    // The trunk, then a branch to «pay» and one to «dwh».
    expect(bus?.trunks).toHaveLength(3);
    // The trunk leaves the block's right side.
    expect(bus?.trunks[0]?.points[0]).toEqual({ x: 96, y: 224 });
    // Each link starts where it leaves its branch and ends at its block.
    const l1 = result.lines.get("l1");
    expect(l1?.x2).toBe(450);
    expect(l1?.y2).toBe(64);
    // A link into the block runs the other way.
    expect(result.lines.get("l3")?.x1).toBe(450);
    expect(result.casing.size).toBe(0);
    // Its full route starts at the block (selection, hit tests).
    expect(result.paths.get("l1")?.[0]).toEqual({ x: 96, y: 224 });
    expect(result.paths.get("l1")?.at(-1)).toEqual({ x: 450, y: 64 });
    expect(result.owners.get("l3")).toBe("kafka");
  });

  it("keeps every metro link in its own lane", () => {
    const result = routesOf(nodes("metro"));
    const starts = ["l1", "l2"].map((id) => result.lines.get(id)?.y1 ?? 0);
    expect(Math.abs((starts[1] ?? 0) - (starts[0] ?? 0))).toBe(LANE);
    expect(result.lines.get("l3")?.y2).toBe(224 + LANE);
    expect(result.casing).toEqual(new Set(["l1", "l2", "l3"]));
    expect(result.bundles.get("kafka")?.bus).toBeNull();
  });

  it("takes a bus's colour and width from its first link, and the defaults without settings", () => {
    const list = nodes("bus").map((node) =>
      node.id === "l1"
        ? { ...node, style: { ...node.style, strokeColor: "#ff0000", strokeWidth: 3 } }
        : node.id === "kafka"
          ? { ...node, bundle: undefined }
          : node,
    );
    const bundle = routesOf(list).bundles.get("kafka");
    expect(bundle?.bus).toMatchObject({ color: "#ff0000", width: 3, radius: NEW_BUNDLE.radius });
    expect(bundle?.settings).toEqual(NEW_BUNDLE);
  });

  it("draws the links' head at the block once, on the trunk", () => {
    // Every link points into the block (`endArrow` at it).
    const into = (id: string, from: string) => {
      const link = line(id, from, "hub", "hub");
      return { ...link, style: { ...link.style, endArrow: "arrow" as const } } as StyledNode;
    };
    const list = [
      block("hub", 0, 200, { bundle: settings("bus") }),
      block("a", 400, 0),
      block("b", 400, 400),
      into("x", "a"),
      into("y", "b"),
    ];
    const result = routesOf(list);
    expect(result.bundles.get("hub")?.bus?.trunks[0]?.arrow).toBe("arrow");
    const scene = deriveScene(list);
    for (const id of ["x", "y"]) {
      expect(scene.byId.get(id)?.style.endArrow).toBe("none");
      expect(scene.unbundled.get(id)?.style.endArrow).toBe("arrow");
    }
    // A metro's links keep their own heads.
    const metro = deriveScene(patched(list, "hub", { bundle: settings("metro") }));
    expect(metro.byId.get("x")?.style.endArrow).toBe("arrow");
  });

  it("covers its routes in its extent", () => {
    const bundle = routesOf(nodes("bus")).bundles.get("kafka");
    expect(bundle?.extent.x).toBe(96);
    expect((bundle?.extent.x ?? 0) + (bundle?.extent.width ?? 0)).toBe(450);
  });

  for (const mode of ["bus", "metro"] as const) {
    it(`moves its ${mode} trunk, keeps the ends, never into the block nor past the borders ahead`, () => {
      const list = nodes(mode);
      const before = routesOf(list);
      const moved = (offset: Point) =>
        routesOf(patched(list, "kafka", { bundle: { ...settings(mode), offset } }));
      const after = moved({ x: -64, y: 48 });
      expect(after.bundles.get("kafka")?.handle).toEqual({
        x: (before.bundles.get("kafka")?.handle.x ?? 0) - 64,
        y: (before.bundles.get("kafka")?.handle.y ?? 0) + 48,
      });
      for (const [id, path] of before.paths) {
        const shifted = after.paths.get(id);
        expect(shifted?.[0]).toEqual(path[0]);
        expect(shifted?.at(-1)).toEqual(path.at(-1));
        expect(shifted).not.toEqual(path);
        // Every segment stays orthogonal, the new lead included.
        for (let i = 1; i < (shifted?.length ?? 0); i++) {
          expect(
            shifted?.[i]?.x === shifted?.[i - 1]?.x || shifted?.[i]?.y === shifted?.[i - 1]?.y,
          ).toBe(true);
        }
      }
      // Pushed into the frames ahead, the fork stays a grid step (and a
      // metro's lanes) short of their border: every link keeps a branch.
      const pushed = moved({ x: 400, y: 0 });
      expect(pushed.bundles.get("kafka")?.handle.x).toBeLessThanOrEqual(400 - 16);
      // Pulled far back over the block, the fork stays a stub out of it.
      const back = moved({ x: -400, y: 0 });
      expect(back.bundles.get("kafka")?.handle.x).toBe(96 + 24);
      for (const path of back.paths.values()) {
        for (const p of path.slice(1)) expect(p.x).toBeGreaterThanOrEqual(96);
      }
    });
  }
});

describe("bundledLine", () => {
  it("gives a bus's links one width; dropping the field gives each its own back", () => {
    const list = nodes("bus").map((node) =>
      node.type === "line"
        ? { ...node, style: { ...node.style, strokeWidth: node.id === "l1" ? 6 : 1 } }
        : node,
    );
    const widths = (scene: ReturnType<typeof deriveScene>) =>
      scene.nodes.filter((node) => node.type === "line").map((node) => node.style.strokeWidth);
    const bundled = deriveScene(list);
    expect(widths(bundled)).toEqual([6, 6, 6]);
    for (const node of bundled.nodes) {
      if (node.type === "line") expect(node.style.routing).toBe("orthogonal");
    }
    const apart = deriveScene(
      list.map((node) => (node.type === "line" ? { ...node, bundle: undefined } : node)),
    );
    expect(widths(apart)).toEqual([6, 1, 1]);
    // What a bundled link is without it: the same as the line apart.
    for (const node of apart.nodes) {
      if (node.type === "line") {
        expect({ ...bundled.unbundled.get(node.id), bundle: undefined }).toEqual(node);
      }
    }
  });

  it("is the line itself when it is in no bundle", () => {
    const result = routesOf(nodes("bus"));
    const free = line("free", "a", "b") as StyledNode & { type: "line" };
    expect(bundledLine(free, result)).toBe(free);
  });
});

describe("gathering", () => {
  const page = () => [
    block("hub", 0, 200),
    block("a", 400, 0),
    block("b", 400, 200),
    block("c", 400, 400),
    line("out-a", "hub", "a"),
    line("out-b", "hub", "b"),
    line("in-c", "c", "hub"),
    line("a-b", "a", "b"),
    line("free", "hub", null),
  ];
  const target = (ids: string[], list = page()) =>
    gatherTarget(
      list.filter((node) => ids.includes(node.id)),
      routesOf(list).bundles,
      byIdOf(list),
    );

  it("gathers lines at the block they share, at either end (R5)", () => {
    expect(target(["out-a", "out-b"])).toEqual({ block: "hub", lines: ["out-a", "out-b"] });
    expect(target(["out-a", "in-c"])).toEqual({ block: "hub", lines: ["out-a", "in-c"] });
    // A line with a free end does not count.
    expect(target(["out-a", "out-b", "free"])).toEqual({ block: "hub", lines: ["out-a", "out-b"] });
  });

  it("says why when the lines share no block, or one line has no bundle to join", () => {
    expect(target(["out-a", "a-b", "in-c"])).toEqual({ reason: "у связей нет общего блока" });
    expect(target(["free"])).toEqual({ reason: "у связей нет общего блока" });
    expect(target(["out-a"])).toEqual({ reason: "нужны две связи или больше" });
  });

  it("adds to the bundle there already, which wins between shared ends", () => {
    const list = [
      ...patched(page(), ["out-a", "out-b"], { bundle: "hub" }),
      line("again", "hub", "a"),
    ];
    expect(target(["again"], list)).toEqual({ block: "hub", lines: ["again"] });
    // Two lines between a and hub: hub has the bundle.
    const twice = [...list, line("back", "a", "hub")];
    expect(target(["again", "back"], twice)).toEqual({ block: "hub", lines: ["again", "back"] });
  });

  it("keeps a bundle's settings when gathering into it, else starts a new one", () => {
    const list = nodes("metro");
    const bundle = routesOf(list).bundles.get("kafka");
    expect(gatherSettings(bundle).mode).toBe("metro");
    expect(gatherSettings(bundle, { mode: "bus" }).mode).toBe("bus");
    expect(gatherSettings(undefined)).toEqual(NEW_BUNDLE);
    expect(gatherSettings(undefined, { mode: "metro" })).toEqual({ ...NEW_BUNDLE, mode: "metro" });
  });

  it("says which way the links run", () => {
    const list = nodes("bus");
    const result = routesOf(list);
    expect(bundleWay(result.bundles.get("kafka") as never, byIdOf(list))).toBe("both");
    const out = list.filter((node) => node.id !== "l3");
    expect(bundleWay(routesOf(out).bundles.get("kafka") as never, byIdOf(out))).toBe("out");
  });

  it("names a selected bundle on its chip", () => {
    expect(bundleChip(10, "bus")).toBe("пучок · 10 связей · шина");
    expect(bundleChip(2, "metro")).toBe("пучок · 2 связи · метро");
    expect(bundleChip(21, "bus")).toBe("пучок · 21 связь · шина");
  });
});

describe("crossings", () => {
  it("finds crossings of interiors only", () => {
    const at = (x: number, y: number) => ({ x, y });
    expect(
      anyCross([
        [at(0, 0), at(10, 10)],
        [at(0, 10), at(10, 0)],
      ]),
    ).toBe(true);
    // Meeting at an end is no crossing.
    expect(
      anyCross([
        [at(0, 0), at(10, 10)],
        [at(0, 0), at(10, 0)],
      ]),
    ).toBe(false);
  });
});

describe("the selection", () => {
  const list = [...nodes("bus"), line("l4", "billing", "notify"), line("l5", "billing", "loader")];
  const result = routesOf(list);
  const byId = byIdOf(list);
  const select = (ids: string[]) =>
    bundleSelection(
      result,
      ids.map((id) => byId.get(id) as StyledNode),
      byId,
    );

  it("is the bundle whole only while exactly its links are selected", () => {
    expect(wholeBundle(result, ["l1", "l2", "l3"])?.block).toBe("kafka");
    expect(wholeBundle(result, ["l3", "l1", "l2"])?.block).toBe("kafka");
    expect(wholeBundle(result, ["l1", "l2"])).toBeNull();
    expect(wholeBundle(result, ["l1", "l2", "l3", "l4"])).toBeNull();
    expect(linkBundle(result, ["l2"])?.block).toBe("kafka");
    expect(linkBundle(result, ["l4"])).toBeNull();
    expect(select(["l1", "l2", "l3"])).toMatchObject({
      kind: "bundle",
      name: "kafka",
      links: 3,
      way: "both",
      settings: { mode: "bus" },
    });
  });

  it("is one link of it, k of N, from where to where", () => {
    expect(select(["l2"])).toEqual({
      kind: "link",
      block: "kafka",
      name: "kafka",
      index: 2,
      links: 3,
      route: "kafka → notify",
      follow: true,
    });
  });

  it("offers lines to gather at the block they share, or says why not", () => {
    expect(select(["l4", "l5"])).toMatchObject({ kind: "lines", lines: 2, name: "billing" });
    expect(select(["l1", "l4"])).toMatchObject({ kind: "lines", name: "billing", mode: null });
    expect(select(["l4", "l3"])).toMatchObject({ reason: "у связей нет общего блока" });
    // One line alone, with no bundle at its ends: nothing.
    expect(select(["l4"])).toBeNull();
  });

  it("tells a block's bundle size, and nothing for a block without one (never gathers from it)", () => {
    expect(select(["billing"])).toBeNull();
    expect(select(["kafka"])).toEqual({ kind: "block", links: 3 });
    expect(select(["loader"])).toBeNull();
  });
});

describe("picking", () => {
  it("picks a bundle by its route; the trunk to drop on leaves out the last runs", () => {
    const result = routesOf(nodes("bus"));
    expect(bundleAt(result, { x: 100, y: 224 }, 4)).toBe("kafka");
    expect(bundleAt(result, { x: 300, y: 600 }, 4)).toBeNull();
    // On l1's last run, before its block.
    expect(bundleAt(result, { x: 445, y: 64 }, 2)).toBe("kafka");
    expect(bundleAt(result, { x: 445, y: 64 }, 2, true)).toBeNull();
  });

  it("picks the nearest metro lane, not the last one drawn", () => {
    const list = nodes("metro");
    const result = routesOf(list);
    const own = (id: string) => result.paths.get(id) ?? [];
    for (const id of ["l1", "l2", "l3"]) {
      const path = result.paths.get(id) ?? [];
      const a = path[0] as Point;
      const b = path[1] as Point;
      expect(pickLink(result, "kafka", { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, own)).toBe(id);
    }
  });

  it("on a shared bus trunk, picks the link branching off nearest", () => {
    const list = nodes("bus");
    const result = routesOf(list);
    const scene = deriveScene(list);
    const own = (id: string) => {
      const drawn = scene.byId.get(id);
      return drawn?.type === "line" ? linePath(drawn) : [];
    };
    // On the trunk next to the block: all three are as near; the link whose
    // own part is nearest wins, the same every time.
    const near = { x: 100, y: 224 };
    const first = pickLink(result, "kafka", near, own);
    expect(first).not.toBeNull();
    expect(pickLink(result, "kafka", near, own)).toBe(first);
    // On the branch towards «dwh»: its only link.
    const branch = result.bundles.get("kafka")?.bus?.trunks[2]?.points ?? [];
    const mid = {
      x: ((branch[0] as Point).x + (branch[1] as Point).x) / 2,
      y: ((branch[0] as Point).y + (branch[1] as Point).y) / 2,
    };
    expect(pickLink(result, "kafka", mid, own)).toBe("l3");
  });

  it("moves the trunk on the grid", () => {
    expect(movedOffset(undefined, { x: 7, y: 25 })).toEqual({ x: 0, y: 32 });
    expect(movedOffset({ x: 16, y: 0 }, { x: -9, y: -7 })).toEqual({ x: 0, y: 0 });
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
    const bundle = routesOf(list);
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
    const result = routesOf(list);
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
      const result = routesOf(list);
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

  it("uses independent outward arms when targets surround the block", () => {
    const list: StyledNode[] = [block("s", 0, 200, { bundle: settings("metro") })];
    [
      [-50, 450],
      [-50, 550],
      [400, 100],
      [200, 0],
    ].forEach(([x, y], i) => {
      list.push(block(`t${i}`, x as number, y as number), line(`l${i}`, "s", `t${i}`, "s"));
    });
    const result = routesOf(list);
    expect(lineGaps(routed(list)).size).toBe(0);
    // The two targets below the block keep separate terminal slots.
    expect(Math.abs((result.lines.get("l0")?.x2 ?? 0) - (result.lines.get("l1")?.x2 ?? 0))).toBe(
      LANE,
    );
    expect(result.lines.get("l0")?.y1).toBe(248);
    expect(result.lines.get("l2")?.x1).toBe(96);
  });

  it("branches by the nearest nested container rather than the enclosing frame", () => {
    const list: StyledNode[] = [
      block("s", 0, 200, { bundle: settings("bus") }),
      frame("sheet", 350, 0),
      { ...frame("outer", 380, 0), type: "container", parent: "sheet", width: 600, height: 700 },
      { ...frame("inner", 500, 0), type: "container", parent: "outer", width: 240 },
      block("t1", 540, 40, { parent: "inner" }),
      block("t2", 540, 140, { parent: "inner" }),
      block("t3", 450, 440, { parent: "outer" }),
      line("a", "s", "t1", "s"),
      line("b", "s", "t2", "s"),
      line("c", "s", "t3", "s"),
    ];
    const result = routesOf(list);
    // The trunk, a branch to «inner», one to «outer».
    expect(result.bundles.get("s")?.bus?.trunks).toHaveLength(3);
    expect(result.lines.get("a")?.x1).toBe(476);
  });
});

// The design's 6.x fan: Kafka in «Ядро», three targets in «Платежи» and four
// in «Аналитика» to the right, three in «Поиск и CRM» below, side by side.
// Random pages (testing.ts randomScene: buses and metros, sharp and rounded,
// weighted, in frames and containers): every link drawn unbroken. The seeds
// include those that once broke — a drop moved back before a rail's turn, a
// run leaving just past a rounded corner or the other way from a corner.
describe("bundles on random pages", () => {
  it("draw every link unbroken", () => {
    const broken: string[] = [];
    for (const seed of [1, 2, 3, 4, 11, 21, 33, 59]) {
      const list = resolveConnectors(randomScene(seededRandom(seed)));
      const result = bundleRoutes(list, frameTree(list));
      for (const bundle of result.bundles.values()) {
        const gaps = drawnGaps(bundle, result);
        if (gaps.length > 0) broken.push(`${seed} ${bundle.block}: ${JSON.stringify(gaps)}`);
      }
    }
    expect(broken).toEqual([]);
  }, 20_000);
});

describe("the Kafka fan (6.3–6.4)", () => {
  const box = (id: string, type: string, x: number, y: number, w: number, h: number) =>
    ({ ...frame(id, x, y), type, width: w, height: h }) as StyledNode;
  const fan = (bundle: object) => {
    const list: StyledNode[] = [
      { ...box("core", "container", 30, 238, 166, 100), text: "Ядро" },
      { ...box("pay", "container", 570, 69, 266, 147), text: "Платежи" },
      { ...box("an", "container", 570, 334, 266, 184), text: "Аналитика" },
      { ...box("crm", "container", 206, 437, 324, 80), text: "Поиск и CRM" },
      block("kafka", 50, 267, { width: 130, height: 44, parent: "core", bundle: bundle as never }),
    ];
    const target = (id: string, x: number, y: number, w: number, parent: string) => {
      list.push(block(id, x, y, { width: w, height: 26, parent }));
      list.push(line(`l-${id}`, "kafka", id, "kafka"));
    };
    ["billing", "antifraud", "notify"].forEach((id, i) => {
      target(id, 626, 96 + i * 36, 132, "pay");
    });
    ["dwh", "reports", "ml", "rec"].forEach((id, i) => {
      target(id, 626, 362 + i * 36, 132, "an");
    });
    ["search", "crm-sync", "audit"].forEach((id, i) => {
      target(id, 220 + i * 102, 466, 97, "crm");
    });
    return list;
  };
  // The blocks a polyline runs through (2px in), but the two it joins.
  const throughBlocks = (path: readonly Point[], skip: readonly string[], list: StyledNode[]) =>
    list.filter((node) => {
      if (node.type !== "rect" || skip.includes(node.id)) return false;
      const x0 = node.x + 2;
      const x1 = node.x + node.width - 2;
      const y0 = node.y + 2;
      const y1 = node.y + node.height - 2;
      return path.slice(1).some((b, i) => {
        const a = path[i] as Point;
        return (
          Math.max(a.x, b.x) > x0 &&
          Math.min(a.x, b.x) < x1 &&
          Math.max(a.y, b.y) > y0 &&
          Math.min(a.y, b.y) < y1
        );
      });
    });

  for (const mode of ["bus", "metro"] as const) {
    it(`runs the ${mode} through no block and gives each target its own end`, () => {
      const list = fan({ ...NEW_BUNDLE, mode });
      const result = routesOf(list);
      for (const node of list) {
        if (node.type !== "line") continue;
        const path = result.paths.get(node.id) ?? [];
        const target = node.endBinding?.nodeId as string;
        expect(throughBlocks(path, ["kafka", target], list).map((n) => n.id)).toEqual([]);
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1] as Point;
          const b = path[i] as Point;
          expect(a.x === b.x || a.y === b.y).toBe(true);
        }
      }
      // The links into «Поиск и CRM» come down onto their blocks' tops.
      for (const id of ["search", "crm-sync", "audit"]) {
        expect(result.paths.get(`l-${id}`)?.at(-1)?.y).toBe(466);
      }
      // Those ahead come in from the left.
      expect(result.paths.get("l-billing")?.at(-1)?.x).toBe(626);
    });
  }

  // Whether a polyline passes through a box.
  const through = (
    path: readonly Point[],
    box: { x: number; y: number; width: number; height: number },
  ) =>
    path.slice(1).some((b, i) => {
      const a = path[i] as Point;
      return (
        Math.max(a.x, b.x) > box.x &&
        Math.min(a.x, b.x) < box.x + box.width &&
        Math.max(a.y, b.y) > box.y &&
        Math.min(a.y, b.y) < box.y + box.height
      );
    });

  for (const mode of ["bus", "metro"] as const) {
    it(`keeps the ${mode} off the containers' names and drops into blocks from the trunk's side`, () => {
      const list = fan({ ...NEW_BUNDLE, mode });
      const result = routesOf(list);
      // «Поиск и CRM», reached from above, names itself at the bottom.
      const below = captionsBelow(list, frameTree(list));
      expect([...below]).toEqual(["crm"]);
      const names = list.flatMap((node) => {
        const box = containerTagBox(node, below.has(node.id));
        return box ? [box] : [];
      });
      expect(names).toHaveLength(4);
      for (const [id, path] of result.paths) {
        for (const name of names) expect(through(path, name), id).toBe(false);
        const [a, b] = path.slice(-2) as [Point, Point];
        if (["l-search", "l-crm-sync", "l-audit"].includes(id)) {
          // From above, straight down onto the block's top.
          expect(a.x).toBe(b.x);
          expect(b.y).toBe(466);
          expect(a.y).toBeLessThan(437);
        } else {
          // From the left, into the block's near side.
          expect(a.y).toBe(b.y);
          expect(b.x).toBe(626);
          expect(a.x).toBeLessThan(570);
        }
      }
      // «search-index»'s run comes down onto it (its name is at the bottom).
      const search = result.paths.get("l-search")?.at(-1) as Point;
      expect(search.x).toBeGreaterThan(220);
      expect(search.x).toBeLessThan(220 + 97);
    });
  }

  it("turns each metro lane ahead once, in a column short of the containers (6.4)", () => {
    const result = routesOf(fan({ ...NEW_BUNDLE, mode: "metro" }));
    const ahead = ["billing", "antifraud", "notify", "dwh", "reports", "ml", "rec"];
    const turns = ahead.map((id) => {
      const path = result.paths.get(`l-${id}`) ?? [];
      // Kafka, the turn, the block's level, the block.
      expect(path).toHaveLength(4);
      const [start, turn, level, end] = path as [Point, Point, Point, Point];
      expect(start.x).toBe(180);
      expect(turn.y).toBe(start.y);
      expect(level.x).toBe(turn.x);
      expect(end.y).toBe(level.y);
      return turn.x;
    });
    // Those going up turn the topmost first, those going down the
    // bottommost first, all within lanes of the last column before «Платежи».
    expect(turns).toEqual([536, 541, 546, 546, 541, 536, 531]);
    // The lanes into «Поиск и CRM» leave first, the one to the nearest block
    // outermost and lowest.
    const crm = ["search", "crm-sync", "audit"].map((id) => result.paths.get(`l-${id}`) ?? []);
    expect(crm.map((path) => path[1]?.x)).toEqual([234.5, 239.5, 244.5]);
    expect(crm.map((path) => path[2]?.y)).toEqual([413, 408, 403]);
  });

  it("falls back to branches when a lane's run would cut through a block", () => {
    // A block where the lanes up would turn.
    const list = [
      ...fan({ ...NEW_BUNDLE, mode: "metro" }),
      block("wall", 528, 200, { width: 24, height: 24 }),
    ];
    const result = routesOf(list);
    for (const node of list) {
      if (node.type !== "line") continue;
      const path = result.paths.get(node.id) ?? [];
      expect(through(path, { x: 530, y: 202, width: 20, height: 20 }), node.id).toBe(false);
    }
    // A branch to each group, a turn into each block.
    expect(result.paths.get("l-billing")?.length).toBeGreaterThan(4);
  });

  it("drops a bus's runs straight off the trunk to the blocks beside it", () => {
    const result = routesOf(fan({ ...NEW_BUNDLE, mode: "bus" }));
    const trunk = result.bundles.get("kafka")?.bus?.trunks[0]?.points ?? [];
    // The trunk leaves Kafka's middle and runs straight to the spine.
    expect(trunk[0]).toEqual({ x: 180, y: 289 });
    expect(trunk.every((p) => p.y === 289)).toBe(true);
    for (const id of ["search", "crm-sync", "audit"]) {
      // Only its own drop is drawn for the link: one straight run, from
      // where it has curved off the trunk (an arc of the bundle's radius,
      // drawn with the trunk).
      const drawn = result.lines.get(`l-${id}`);
      expect(drawn?.points).toEqual([]);
      expect(drawn?.x1).toBe(drawn?.x2);
      expect(drawn?.y1).toBe(289 + 2 * NEW_BUNDLE.radius);
      expect(result.paths.get(`l-${id}`)?.[1]?.y).toBe(289);
    }
    // One spine for both containers ahead, short of them.
    expect(result.bundles.get("kafka")?.handle.x).toBe(570 - 24);
    // Rounded elbows: every drop and branch curves off the trunk and the
    // spine (6.3), no square T anywhere; sharp ones meet square.
    const bundle = result.bundles.get("kafka");
    if (!bundle) throw new Error("no bundle");
    expect(squareJoins(bundle, result)).toEqual([]);
    // Where the trunk meets the spine (Платежи above, Аналитика below) its
    // two arcs fork off the trunk's end; the spine is cut there, no «)».
    const { forks, through } = forksThroughSpine(bundle);
    expect(forks).toBe(1);
    expect(through).toEqual([]);
    // Every link drawn unbroken, from Kafka to its arrowhead.
    expect(drawnGaps(bundle, result)).toEqual([]);
    const sharp = routesOf(fan({ ...NEW_BUNDLE, mode: "bus", elbow: "sharp" }));
    const square = sharp.bundles.get("kafka");
    if (!square) throw new Error("no bundle");
    expect(squareJoins(square, sharp).length).toBeGreaterThanOrEqual(10);
    expect(result.bundles.get("kafka")?.containers).toBe(3);
  });

  it("keeps the metro's lanes from crossing", () => {
    const list = fan({ ...NEW_BUNDLE, mode: "metro" });
    const result = routesOf(list);
    const routed = list.map((node) =>
      node.type === "line" && result.lines.has(node.id)
        ? ({ ...node, ...result.lines.get(node.id) } as StyledNode)
        : node,
    );
    expect([...lineGaps(routed).values()].flat()).toHaveLength(0);
    expect(result.casing.size).toBe(10);
  });

  it("weights a metro's shared runs by the links they carry", () => {
    const result = routesOf(fan({ ...NEW_BUNDLE, mode: "metro", weighted: true }));
    const bus = result.bundles.get("kafka")?.bus;
    expect(bus).not.toBeNull();
    expect(result.casing.size).toBe(0);
    // The trunk carries all ten, the branch into «Платежи» three.
    expect(bus?.trunks[0]?.width).toBe(weightedWidth(DEFAULT_STYLE.strokeWidth, 10));
    expect(
      bus?.trunks.some((trunk) => trunk.width === weightedWidth(DEFAULT_STYLE.strokeWidth, 3)),
    ).toBe(true);
    expect(weightedWidth(1, 1)).toBe(1);
    expect(weightedWidth(1, 100)).toBe(12);
    // A bus is never weighted: its shared part is as wide as its links all
    // along (the spec: «толщина одинаковая»).
    const plain = routesOf(fan({ ...NEW_BUNDLE, mode: "bus", weighted: true }));
    const trunks = plain.bundles.get("kafka")?.bus?.trunks ?? [];
    expect(trunks.length).toBeGreaterThan(0);
    expect(trunks.every((trunk) => trunk.width === undefined)).toBe(true);
    expect(plain.bundles.get("kafka")?.bus?.width).toBe(DEFAULT_STYLE.strokeWidth);
  });

  it("leaves a link on its own route, still in the bundle («Вести по пучку» off)", () => {
    const list = patched(fan({ ...NEW_BUNDLE, mode: "bus" }), "l-billing", { bundleFree: true });
    const result = routesOf(list);
    expect(result.bundles.get("kafka")?.members).toHaveLength(10);
    expect(result.owners.get("l-billing")).toBe("kafka");
    expect(result.lines.has("l-billing")).toBe(false);
    const own = list.find((node) => node.id === "l-billing") as StyledNode & { type: "line" };
    expect(result.paths.get("l-billing")).toEqual(linePath(own));
    expect(bundledLine(own, result)).toBe(own);
  });
});

describe("headings", () => {
  const bundle = {
    kind: "bundle" as const,
    block: "k",
    name: "Kafka",
    settings: NEW_BUNDLE,
    links: 10,
    way: "out" as const,
    containers: 3,
  };

  it("names a bundle, one of its links and lines to gather", () => {
    expect(bundleHeading(bundle)).toEqual({
      title: "Пучок связей",
      caption: "Шина · Kafka → 10 целей",
    });
    expect(
      bundleHeading({ ...bundle, way: "in", settings: { ...NEW_BUNDLE, mode: "metro" } }),
    ).toEqual({ title: "Пучок связей", caption: "Метро · 10 источников → Kafka" });
    expect(
      bundleHeading({
        kind: "link",
        block: "k",
        name: "Kafka",
        index: 1,
        links: 10,
        route: "Kafka → billing",
        follow: true,
      }),
    ).toEqual({ title: "Связь", caption: "Kafka → billing · в пучке" });
    const lines = {
      kind: "lines" as const,
      lines: 10,
      name: "Kafka",
      way: "out" as const,
      reason: null,
      mode: null,
    };
    expect(bundleHeading(lines)).toEqual({ title: "Связи", caption: "Выбрано 10 · все из Kafka" });
    expect(bundleHeading({ ...lines, name: null, reason: "у связей нет общего блока" })).toBeNull();
    expect(bundleHeading({ kind: "block", links: 3 })).toBeNull();
  });

  it("sums a bundle up: links, which way, containers or contours", () => {
    expect(bundleSummary(bundle)).toEqual({
      count: "10 связей",
      way: "из",
      containers: "3 контейнера",
    });
    expect(
      bundleSummary({ ...bundle, containers: 1, settings: { ...NEW_BUNDLE, mode: "metro" } }),
    ).toMatchObject({ containers: "1 контур" });
    expect(bundleSummary({ ...bundle, containers: 0 }).containers).toBeNull();
  });
});

describe("a bundle's band", () => {
  it("spans each route's first run, from the block to its first turn", () => {
    const paths = new Map([
      [
        "a",
        [
          { x: 100, y: 50 },
          { x: 300, y: 50 },
          { x: 300, y: 400 },
        ],
      ],
      [
        "b",
        [
          { x: 100, y: 55 },
          { x: 180, y: 55 },
          { x: 180, y: 400 },
        ],
      ],
      ["c", [{ x: 100, y: 60 }]],
    ]);
    expect(bundleBand({ members: ["a", "b", "c", "gone"] }, paths)).toEqual({
      x: 100,
      y: 50,
      width: 200,
      height: 5,
    });
    expect(bundleBand({ members: ["c"] }, paths)).toBeNull();
  });
});

describe("roundJunctions", () => {
  const p = (x: number, y: number) => ({ x, y });
  it("curves a run off the middle of another: the run starts past its arc", () => {
    const { trunks, owns } = roundJunctions(
      [{ points: [p(0, 0), p(100, 0)] }],
      [[p(50, 0), p(50, 60)]],
      10,
    );
    expect(owns).toEqual([[p(50, 20), p(50, 60)]]);
    // The trunk stays whole; the arc's patch comes from upstream.
    expect(trunks).toEqual([
      { points: [p(0, 0), p(100, 0)] },
      { points: [p(30, 0), p(50, 0), p(50, 20)] },
    ]);
  });

  it("stops a run short where everything leaving its end turns, and forks off it", () => {
    const { trunks } = roundJunctions(
      [
        { points: [p(0, 0), p(100, 0)], arrow: "arrow" },
        { points: [p(100, 0), p(100, -60)] },
        { points: [p(100, 0), p(100, 60)] },
      ],
      [],
      10,
    );
    // The trunk ends where the arcs begin; both halves of the spine start
    // past their arcs — nothing passes the junction, the arcs fork off the
    // trunk's end (6.3), no «)».
    expect(trunks[0]?.points).toEqual([p(0, 0), p(90, 0)]);
    expect(trunks[1]?.points).toEqual([p(100, -20), p(100, -60)]);
    expect(trunks[2]?.points).toEqual([p(100, 20), p(100, 60)]);
    expect(trunks.slice(3).map((t) => t.points)).toEqual([
      [p(80, 0), p(100, 0), p(100, -20)],
      [p(80, 0), p(100, 0), p(100, 20)],
    ]);
  });

  it("splits a run the trunk ends inside, so both ways curve off it", () => {
    const { trunks } = roundJunctions(
      [{ points: [p(0, 0), p(100, 0)] }, { points: [p(100, -60), p(100, 60)] }],
      [],
      10,
    );
    expect(trunks.map((t) => t.points)).toEqual([
      [p(0, 0), p(90, 0)],
      [p(100, -20), p(100, -60)],
      [p(100, 20), p(100, 60)],
      [p(80, 0), p(100, 0), p(100, -20)],
      [p(80, 0), p(100, 0), p(100, 20)],
    ]);
  });

  it("drops a stretch lying on the spine across a fork and shares the room with a run near it", () => {
    const { trunks, owns } = roundJunctions(
      [
        { points: [p(0, 0), p(100, 0)] },
        { points: [p(100, 0), p(100, -60)] },
        { points: [p(100, 0), p(100, 60)] },
        // A group's stretch over both halves, across the trunk's end.
        { points: [p(100, -16), p(100, 30)] },
      ],
      [[p(100, -16), p(160, -16)]],
      10,
    );
    // The stretch is gone; the fork's arcs take a third of the way to the
    // link leaving 16px up, alike both ways.
    const t = 16 / 3;
    expect(trunks.map((x) => x.points).slice(0, 3)).toEqual([
      [p(0, 0), p(100 - t, 0)],
      [p(100, -2 * t), p(100, -60)],
      [p(100, 2 * t), p(100, 60)],
    ]);
    // The link's arc starts past the fork's: its patch reaches back no
    // further than where the fork's arc ends.
    const patch = trunks.find((x) => x.points[1]?.y === -16)?.points;
    expect(patch?.[0]?.x).toBe(100);
    expect(patch?.[0]?.y).toBeCloseTo(-t);
    expect(owns[0]?.[0]?.x).toBeCloseTo(100 + 16 - t);
    // Nothing runs through the corner.
    const corner = p(100, 0);
    for (const x of trunks) {
      const drawn = roundedPolyline(x.points, 10);
      expect(
        drawn.some((q, i) => i > 0 && distanceToSegment(corner, drawn[i - 1] as typeof q, q) < 1),
      ).toBe(false);
    }
  });

  it("changes nothing with sharp elbows", () => {
    const trunks = [{ points: [p(0, 0), p(100, 0)] }];
    const owns = [[p(50, 0), p(50, 60)]];
    expect(roundJunctions(trunks, owns, 0)).toEqual({ trunks, owns });
  });
});
