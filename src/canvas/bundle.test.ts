import { describe, expect, it } from "vitest";
import {
  anyCross,
  autoBundle,
  BundleHints,
  bundleAt,
  bundleChip,
  bundledLine,
  bundleMembers,
  bundleRoutes,
  bundleSelection,
  bundleWay,
  gatherSettings,
  gatherTarget,
  LANE,
  linkBundle,
  looseLinks,
  memberOf,
  movedOffset,
  NEW_BUNDLE,
  parseBundle,
  parseBundleRef,
  pickLink,
  wholeBundle,
} from "./bundle";
import type { StyledNode } from "./doc";
import { frameTree } from "./frames";
import { linePath, type Point } from "./geometry";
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
      autoCollect: false,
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
      autoCollect: true,
      hintOff: true,
      offset: { x: 1e9, y: -32 },
    });
    expect(parsed).toEqual({
      mode: "bus",
      groupBy: "contour",
      elbow: "rounded",
      radius: 80,
      autoCollect: true,
      hintOff: true,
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

  it("counts the links in no bundle drawn at each block, once per end", () => {
    const list = [
      ...nodes("bus"),
      line("l4", "kafka", "billing"),
      line("l5", "billing", "notify"),
      line("free", "kafka", null),
      // Named a bundle of one (not drawn): a link of its own.
      line("l6", "notify", "loader", "notify"),
    ];
    const loose = looseLinks(list, byIdOf(list), routesOf(list).owners);
    expect(loose.get("kafka")?.map((node) => node.id)).toEqual(["l4"]);
    expect(loose.get("billing")?.map((node) => node.id)).toEqual(["l4", "l5"]);
    expect(loose.get("notify")?.map((node) => node.id)).toEqual(["l5", "l6"]);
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
    it(`moves its ${mode} trunk, keeps the ends, never into the block`, () => {
      const list = nodes(mode);
      const before = routesOf(list);
      const moved = (offset: Point) =>
        routesOf(patched(list, "kafka", { bundle: { ...settings(mode), offset } }));
      const after = moved({ x: 64, y: 48 });
      expect(after.bundles.get("kafka")?.handle).toEqual({
        x: (before.bundles.get("kafka")?.handle.x ?? 0) + 64,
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
    expect(gatherSettings(bundle, undefined).mode).toBe("metro");
    expect(gatherSettings(bundle, undefined, { mode: "bus" }).mode).toBe("bus");
    expect(gatherSettings(undefined, { ...NEW_BUNDLE, mode: "metro", hintOff: true })).toEqual({
      ...NEW_BUNDLE,
      hintOff: true,
    });
  });

  it("puts a new link in a bundle that collects automatically, from or to its block", () => {
    const list = patched(nodes("bus"), "kafka", {
      bundle: { ...settings("bus"), autoCollect: true },
    });
    const bundles = routesOf(list).bundles;
    const typeOf = (id: string) => byIdOf(list).get(id)?.type;
    expect(autoBundle("kafka", "loader", bundles, typeOf)).toBe("kafka");
    expect(autoBundle("billing", "kafka", bundles, typeOf)).toBe("kafka");
    expect(autoBundle("kafka", null, bundles, typeOf)).toBeNull();
    expect(autoBundle("billing", "notify", bundles, typeOf)).toBeNull();
    const off = routesOf(nodes("bus")).bundles;
    expect(autoBundle("kafka", "loader", off, typeOf)).toBeNull();
  });

  it("says which way the links run", () => {
    const list = nodes("bus");
    const result = routesOf(list);
    expect(bundleWay(result.bundles.get("kafka") as never, byIdOf(list))).toBe("both");
    const out = list.filter((node) => node.id !== "l3");
    expect(bundleWay(routesOf(out).bundles.get("kafka") as never, byIdOf(out))).toBe("out");
  });

  it("names a selected bundle on its chip", () => {
    expect(bundleChip(10, "bus")).toBe("Пучок · 10 связей · шина");
    expect(bundleChip(2, "metro")).toBe("Пучок · 2 связи · метро");
    expect(bundleChip(21, "bus")).toBe("Пучок · 21 связь · шина");
  });
});

describe("the hint", () => {
  const crossing = (extra: Partial<StyledNode> = {}) =>
    [
      block("source", 0, 0, extra),
      block("a", 300, 0),
      block("b", 300, 100),
      block("c", 300, 200),
      { ...line("a-line", "source", "a"), x1: 100, y1: 50, x2: 300, y2: 200 },
      { ...line("b-line", "b", "source"), x1: 300, y1: 0, x2: 100, y2: 100 },
      { ...line("c-line", "source", "c"), x1: 100, y1: 150, x2: 300, y2: 250 },
    ] as StyledNode[];
  const hintsOf = (list: StyledNode[], hints = new BundleHints()) => {
    const routes = routesOf(list);
    const byId = byIdOf(list);
    return hints.candidates(looseLinks(list, byId, routes.owners), byId, routes.bundles);
  };

  it("needs three links in no bundle, in or out, two of them crossing", () => {
    expect(hintsOf(crossing())).toEqual([{ id: "source", links: 3 }]);
    expect(hintsOf(crossing().slice(0, -1))).toEqual([]);
    const parallel = crossing().map((node) =>
      node.type === "line" ? { ...node, y2: node.y1 } : node,
    );
    expect(hintsOf(parallel)).toEqual([]);
  });

  it("is not offered once closed, or where a bundle gathers already", () => {
    expect(hintsOf(crossing({ bundle: { ...NEW_BUNDLE, hintOff: true } }))).toEqual([]);
    expect(hintsOf(patched(crossing(), ["a-line", "b-line"], { bundle: "source" }))).toEqual([]);
  });

  it("tests crossings again only for a block whose links moved", () => {
    const hints = new BundleHints();
    const list = crossing();
    expect(hintsOf(list, hints)).toHaveLength(1);
    expect(hintsOf(list, hints)).toHaveLength(1);
    const apart = list.map((node) => (node.type === "line" ? { ...node, y2: node.y1 } : node));
    expect(hintsOf(apart, hints)).toEqual([]);
    expect(hintsOf(list, hints)).toHaveLength(1);
  });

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
      (block) => looseLinks(list, byId, result.owners).get(block)?.length ?? 0,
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
    });
  });

  it("offers lines to gather at the block they share, or says why not", () => {
    expect(select(["l4", "l5"])).toMatchObject({ kind: "lines", lines: 2, name: "billing" });
    expect(select(["l1", "l4"])).toMatchObject({ kind: "lines", name: "billing", mode: null });
    expect(select(["l4", "l3"])).toMatchObject({ reason: "у связей нет общего блока" });
    // One line alone, with no bundle at its ends: nothing.
    expect(select(["l4"])).toBeNull();
  });

  it("tells a block's links in no bundle and its bundle's size", () => {
    expect(select(["billing"])).toEqual({ kind: "block", loose: 2, links: 0 });
    expect(select(["kafka"])).toEqual({ kind: "block", loose: 0, links: 3 });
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
      x: ((branch[1] as Point).x + (branch[2] as Point).x) / 2,
      y: ((branch[1] as Point).y + (branch[2] as Point).y) / 2,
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
