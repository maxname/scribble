// The bus on the sheet it once went wrong on (bus-fixture.ts): six links from
// a block in a tall column to blocks in three rectangles stacked on its left.
import { pageDoc } from "@shared/page-doc";
import { describe, expect, it } from "vitest";
import {
  bundleLabelLine,
  bundleRoutes,
  crossingGroup,
  crossingLines,
  labelStretch,
  parseBundle,
  trunkLineId,
} from "./bundle";
import { BUS_CONTOURS, BUS_SOURCE, BUS_TARGETS, busFixture } from "./bus-fixture";
import { readNodes, type StyledNode } from "./doc";
import { frameTree } from "./frames";
import { type Box, GRID, linePath, nodeBounds, type Point } from "./geometry";
import { LineCrossings, lineGaps } from "./jumps";
import { deriveScene } from "./scene";
import { drawnGaps, forksThroughSpine, squareJoins } from "./testing";
import { lineLabelBox } from "./text";

const sheet = (
  mode: "bus" | "metro",
  extra: object[] = [],
  elbow?: "sharp" | "rounded",
  radius?: number,
) => {
  const fields = busFixture(true, mode).map((node) =>
    (elbow || radius !== undefined) && node.id === BUS_SOURCE
      ? {
          ...node,
          bundle: {
            ...(node.bundle as object),
            ...(elbow && { elbow }),
            ...(radius !== undefined && { radius }),
          },
        }
      : node,
  );
  const nodes = readNodes(pageDoc([...fields, ...extra] as never));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return { nodes, byId, result: bundleRoutes(nodes, frameTree(nodes), byId) };
};
const boxOf = (byId: ReadonlyMap<string, StyledNode>, id: string) =>
  nodeBounds(byId.get(id) as StyledNode);
const segments = (path: readonly Point[]) =>
  path.slice(1).map((b, i) => [path[i] as Point, b] as const);
// Whether a segment passes through a box's inside (1px in).
const cuts = ([a, b]: readonly [Point, Point], box: Box) =>
  Math.max(a.x, b.x) > box.x + 1 &&
  Math.min(a.x, b.x) < box.x + box.width - 1 &&
  Math.max(a.y, b.y) > box.y + 1 &&
  Math.min(a.y, b.y) < box.y + box.height - 1;
// Whether a segment runs along one of a box's edges, closer than `band`.
const along = ([a, b]: readonly [Point, Point], box: Box, band: number) => {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  if (a.x === b.x) {
    const overlaps = Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < bottom;
    return overlaps && [box.x, right].some((x) => Math.abs(a.x - x) < band);
  }
  const overlaps = Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < right;
  return overlaps && [box.y, bottom].some((y) => Math.abs(a.y - y) < band);
};
// The rectangle holding a target.
const contourOf = (byId: ReadonlyMap<string, StyledNode>, target: string) =>
  BUS_CONTOURS.find((id) => {
    const outer = boxOf(byId, id);
    const inner = boxOf(byId, target);
    return (
      inner.x >= outer.x &&
      inner.y >= outer.y &&
      inner.x + inner.width <= outer.x + outer.width &&
      inner.y + inner.height <= outer.y + outer.height
    );
  }) as string;

describe("a bus to blocks in rectangles drawn round them", () => {
  for (const mode of ["bus", "metro"] as const) {
    it(`leaves the block once, towards the targets, and crosses no block (${mode})`, () => {
      const { nodes, byId, result } = sheet(mode);
      const source = boxOf(byId, BUS_SOURCE);
      for (const target of BUS_TARGETS) {
        const path = result.paths.get(`link-${target}`) ?? [];
        // Out of the block's left side, towards the targets.
        expect(path[0]?.x).toBe(source.x);
        expect(path[1]?.x).toBeLessThan(source.x);
        const own = [target, contourOf(byId, target), BUS_SOURCE, "support", "sheet"];
        for (const segment of segments(path)) {
          const crossed = nodes.filter(
            (node) =>
              node.type === "rect" && !own.includes(node.id) && cuts(segment, nodeBounds(node)),
          );
          expect(
            crossed.map((node) => node.id),
            `${target}: ${JSON.stringify(segment)}`,
          ).toEqual([]);
        }
      }
    });

    it(`keeps every route off the rectangles' borders, each target its own branch (${mode})`, () => {
      const { byId, result } = sheet(mode);
      for (const target of BUS_TARGETS) {
        const path = result.paths.get(`link-${target}`) ?? [];
        const contour = boxOf(byId, contourOf(byId, target));
        const end = boxOf(byId, target);
        // Into the block's right side, the side facing the spine.
        const [a, b] = path.slice(-2) as [Point, Point];
        expect(b.x).toBe(end.x + end.width);
        expect(a.y).toBe(b.y);
        // Its last run starts a grid step at least outside the border.
        expect(a.x).toBeGreaterThanOrEqual(contour.x + contour.width + GRID);
        // Nothing before it runs along a rectangle's border.
        for (const segment of segments(path.slice(0, -1))) {
          for (const id of BUS_CONTOURS) {
            expect(along(segment, boxOf(byId, id), GRID), `${target} along ${id}`).toBe(false);
          }
        }
      }
    });
  }

  it("draws one trunk, as wide as its links, with no count", () => {
    const { byId, result } = sheet("bus");
    const bundle = result.bundles.get(BUS_SOURCE);
    const source = boxOf(byId, BUS_SOURCE);
    const trunks = bundle?.bus?.trunks ?? [];
    // One leaves the block: the others start on it.
    const fromBlock = trunks.filter((trunk) => trunk.points[0]?.x === source.x);
    expect(fromBlock).toHaveLength(1);
    // The spec: «толщина одинаковая, без точек присоединения и счётчика».
    expect(trunks.every((trunk) => trunk.width === undefined)).toBe(true);
    expect(bundle?.bus?.width).toBe(2);
    expect(Object.keys(bundle?.bus ?? {}).sort()).toEqual(["color", "radius", "trunks", "width"]);
    // Each link drawn on its own is only its short last run.
    for (const target of BUS_TARGETS) {
      expect(result.lines.get(`link-${target}`)?.points).toEqual([]);
    }
    expect(bundle?.containers).toBe(3);
  });

  // Blocks put in the way: one on the trunk's level between the block and
  // the spine, one where the spine would run.
  const walls = [
    { id: "w1", type: "rect", x: 720, y: 816, width: 96, height: 48, parent: "sheet", text: "w1" },
    { id: "w2", type: "rect", x: 592, y: 1000, width: 32, height: 32, parent: "sheet", text: "w2" },
  ];
  for (const mode of ["bus", "metro"] as const) {
    it(`goes round blocks in the way of its trunk and spine (${mode})`, () => {
      const { byId, result } = sheet(mode, walls);
      const paths = [
        ...BUS_TARGETS.map((target) => result.paths.get(`link-${target}`) ?? []),
        ...(result.bundles.get(BUS_SOURCE)?.bus?.trunks ?? []).map((trunk) => trunk.points),
      ];
      for (const path of paths) {
        for (const segment of segments(path)) {
          for (const id of ["w1", "w2"]) {
            expect(cuts(segment, boxOf(byId, id)), `${id}: ${JSON.stringify(segment)}`).toBe(false);
          }
        }
      }
      // Still one way out of the block, every target still reached.
      const starts = new Set(
        BUS_TARGETS.map((t) => JSON.stringify(result.paths.get(`link-${t}`)?.[0])),
      );
      expect(starts.size).toBe(mode === "bus" ? 1 : BUS_TARGETS.length);
    });
  }

  it("curves every run off the shared part with rounded elbows, meets it square with sharp", () => {
    const rounded = sheet("bus").result;
    const bundle = rounded.bundles.get(BUS_SOURCE);
    if (!bundle) throw new Error("no bundle");
    expect(bundle.bus?.radius).toBe(10);
    expect(squareJoins(bundle, rounded)).toEqual([]);
    // The trunk runs into the middle of the spine (targets above and below
    // it): its arcs fork off its end and the spine is cut there — no spine
    // running on between them («)»), as the design's 6.3 draws it.
    const { forks, through } = forksThroughSpine(bundle);
    expect(forks).toBe(1);
    expect(through).toEqual([]);
    // Some runs do leave it: arcs were added where they meet.
    expect(bundle.bus?.trunks.some((trunk) => trunk.points.length === 3)).toBe(true);
    const sharp = sheet("bus", [], "sharp").result;
    const square = sharp.bundles.get(BUS_SOURCE);
    if (!square) throw new Error("no bundle");
    expect(square.bus?.radius).toBe(0);
    // Every link leaves the spine in a square T.
    expect(squareJoins(square, sharp).length).toBeGreaterThanOrEqual(BUS_TARGETS.length);
    // Both reach the same blocks the same way.
    for (const target of BUS_TARGETS) {
      expect(rounded.paths.get(`link-${target}`)?.at(-1)).toEqual(
        sharp.paths.get(`link-${target}`)?.at(-1),
      );
    }
  });

  it("leaves a labelled link's words a run long enough to show its line round them", () => {
    const { result } = sheet("bus");
    // «JDBC» on db4: about 34px of mono words on a patch, a grid step of
    // line on either side.
    const drawn = result.lines.get("link-db4");
    expect(Math.abs((drawn?.x2 ?? 0) - (drawn?.x1 ?? 0))).toBeGreaterThanOrEqual(
      34 + 16 + 2 * GRID,
    );
    // The spine is shared: every branch is as long.
    const unlabelled = result.lines.get("link-db1");
    expect(unlabelled?.x1).toBe(drawn?.x1);
  });

  // «Что за обрезка?»: every link drawn unbroken from the block to its
  // arrowhead, whatever the elbows and their radius.
  for (const mode of ["bus", "metro"] as const) {
    for (const elbow of ["rounded", "sharp"] as const) {
      for (const radius of [4, 10, 20]) {
        it(`draws every link unbroken (${mode}, ${elbow}, radius ${radius})`, () => {
          for (const extra of [[], walls]) {
            const { result } = sheet(mode, extra, elbow, radius);
            const bundle = result.bundles.get(BUS_SOURCE);
            if (!bundle) throw new Error("no bundle");
            expect(drawnGaps(bundle, result)).toEqual([]);
          }
        });
      }
    }
  }

  // The block moved up and down its column: the trunk meets the spine
  // anywhere, at a target's level too (then that link goes straight on from
  // the trunk, and the spine's halves leave the junction both ways).
  it("draws every link unbroken wherever the trunk meets the spine", () => {
    const broken: string[] = [];
    for (let dy = -560; dy <= 560; dy += GRID) {
      for (const radius of [4, 10, 20]) {
        const fields = busFixture(true, "bus").map((node) =>
          node.id === BUS_SOURCE
            ? {
                ...node,
                y: (node.y as number) + dy,
                bundle: { ...(node.bundle as object), elbow: "rounded", radius },
              }
            : node,
        );
        const nodes = readNodes(pageDoc(fields as never));
        const result = bundleRoutes(nodes, frameTree(nodes));
        const bundle = result.bundles.get(BUS_SOURCE);
        if (!bundle) continue;
        const gaps = drawnGaps(bundle, result);
        if (gaps.length > 0) broken.push(`dy ${dy}, radius ${radius}: ${JSON.stringify(gaps)}`);
      }
    }
    expect(broken).toEqual([]);
  });
});

// The fixture's sheet with `extra` nodes, read and derived as the editor does.
const scene = (mode: "bus" | "metro", label?: string, extra: object[] = [], below = false) => {
  const fields = busFixture(true, mode).map((node) =>
    label && node.id === BUS_SOURCE
      ? { ...node, bundle: { ...(node.bundle as object), label } }
      : node,
  );
  const list = below ? [fields[0], ...extra, ...fields.slice(1)] : [...fields, ...extra];
  return deriveScene(readNodes(pageDoc(list as never)));
};
const runOf = (line: StyledNode) =>
  line.type === "line"
    ? [{ x: line.x1, y: line.y1 }, ...(line.points ?? []), { x: line.x2, y: line.y2 }]
    : [];

describe("a bundled link's words", () => {
  it("are drawn in the middle of its last run, in the room left for them", () => {
    const { byId } = scene("bus");
    const link = byId.get("link-db4") as StyledNode;
    const path = linePath(link as never);
    // The middle of its last run (its only one), into db4, on the line.
    const box = lineLabelBox(path, link.type === "line" ? link.labelT : 0.5, 0);
    const [a, b] = path.slice(-2) as [Point, Point];
    expect(box.y).toBe(a.y);
    expect(box.x + box.width / 2).toBeCloseTo((a.x + b.x) / 2, 5);
    expect(link.type === "line" && link.labelOffset).toBe(0);
    // Not on the shared trunk: the run is the link's own.
    expect(link.text).toBe("JDBC");
    expect(Math.abs(b.x - a.x)).toBeGreaterThanOrEqual(34 + 16 + 2 * GRID);
  });
});

describe("a bundle's own words", () => {
  it("are read with its settings, not when blank", () => {
    expect(parseBundle({ mode: "bus", label: "JDBC-шина" })?.label).toBe("JDBC-шина");
    expect(parseBundle({ mode: "bus", label: "  " })?.label).toBeUndefined();
    expect(parseBundle({ mode: "bus", label: 5 })?.label).toBeUndefined();
    expect(parseBundle({ mode: "bus", label: "x".repeat(500) })?.label).toHaveLength(200);
  });

  it("sit on the longest free stretch of the trunk, counted in its extent", () => {
    const { bundles, byId } = scene("bus", "JDBC-шина");
    const bundle = bundles.bundles.get(BUS_SOURCE);
    const label = bundle?.label;
    if (!bundle || !label) throw new Error("no label");
    expect(label.text).toBe("JDBC-шина");
    // On the trunk from the block to the spine (y 840), clear of the fork.
    const [a, b] = label.stretch;
    expect(a.y).toBe(840);
    expect(b.y).toBe(840);
    const trunk = bundle.bus?.trunks[0]?.points ?? [];
    expect(trunk.every((p) => p.y === 840)).toBe(true);
    // Not on any link's own part.
    for (const id of bundle.members) {
      const own = runOf(byId.get(id) as StyledNode);
      expect(own.some((p) => Math.abs(p.y - 840) < 1 && p.x > Math.min(a.x, b.x))).toBe(false);
    }
    const extent = bundle.extent;
    expect(extent.x).toBeLessThanOrEqual(label.box.x);
    expect(extent.y).toBeLessThanOrEqual(label.box.y);
    expect(extent.y + extent.height).toBeGreaterThanOrEqual(label.box.y + label.box.height);
    // As a line's label: along the stretch, at its middle, in the links' style.
    const line = bundleLabelLine(bundle, byId.get("link-db1"));
    expect(line?.type === "line" && [line.x1, line.y1, line.x2, line.y2]).toEqual([
      a.x,
      a.y,
      b.x,
      b.y,
    ]);
    expect(line?.text).toBe("JDBC-шина");
    expect(line?.style.fontFamily).toBe("mono");
  });

  it("sit on the middle lane of a metro", () => {
    const { bundles } = scene("metro", "JDBC-шина");
    const label = bundles.bundles.get(BUS_SOURCE)?.label;
    expect(label?.text).toBe("JDBC-шина");
    const [a, b] = label?.stretch ?? [];
    expect(Math.hypot((b?.x ?? 0) - (a?.x ?? 0), (b?.y ?? 0) - (a?.y ?? 0))).toBeGreaterThan(64);
  });

  it("leave a stretch to type them in when there are none yet", () => {
    const { bundles } = scene("bus");
    const bundle = bundles.bundles.get(BUS_SOURCE);
    expect(bundle?.label?.text).toBe("");
    expect(bundle?.label?.stretch).toBeDefined();
  });

  it("take the longest stretch between the places runs leave", () => {
    const p = (x: number, y: number) => ({ x, y });
    // A trunk 0→300 with runs leaving at 100 and 250: the stretch 100–250.
    expect(
      labelStretch(
        [[p(0, 0), p(300, 0)]],
        [
          [p(100, 0), p(100, 50)],
          [p(250, 0), p(250, 50)],
        ],
        [],
      ),
    ).toEqual([p(100, 0), p(250, 0)]);
    // A metro: the middle lane's longest run but its first and last.
    expect(
      labelStretch(
        [],
        [],
        [
          [p(0, 0), p(10, 0), p(10, 200), p(50, 200)],
          [p(0, 5), p(15, 5), p(15, 300), p(60, 300)],
          [p(0, 10), p(20, 10), p(20, 400), p(70, 400)],
        ],
      ),
    ).toEqual([p(15, 5), p(15, 300)]);
  });
});

// A grey line across the trunk (x 780, the trunk at y 840, the spine at x
// 648 — off it), over the bundle or under it.
const across = {
  id: "grey",
  type: "line",
  x1: 780,
  y1: 700,
  x2: 780,
  y2: 1000,
  strokeColor: "#5f5f5f",
  strokeWidth: 2,
  strokeStyle: "solid",
  routing: "straight",
  startArrow: "none",
  endArrow: "none",
  text: "",
};
// A grey line across the links' own parts into the Test group (x 600).
const acrossOwn = { ...across, id: "grey-own", x1: 600, x2: 600, y1: 760, y2: 1000 };

describe("a bundle crossing lines", () => {
  it("fades its trunk under a line over it, as a line does", () => {
    const { gaps, bundles } = scene("bus", undefined, [across]);
    const bus = bundles.bundles.get(BUS_SOURCE)?.bus;
    const index = bus?.trunks.findIndex((trunk) =>
      trunk.points.some((q, i) => i > 0 && q.y === 840 && (trunk.points[i - 1] as Point).y === 840),
    );
    const under = gaps.get(trunkLineId(BUS_SOURCE, index ?? -1)) ?? [];
    expect(under.map((gap) => gap.point)).toEqual([{ x: 780, y: 840 }]);
    expect(gaps.get("grey")).toBeUndefined();
  });

  it("fades a line under it", () => {
    const { gaps } = scene("bus", undefined, [across], true);
    expect(gaps.get("grey")?.map((gap) => gap.point)).toEqual([{ x: 780, y: 840 }]);
    for (const [id] of gaps) expect(id.includes("trunk")).toBe(false);
  });

  it("fades a metro's lanes, or a line under them, the same way", () => {
    const over = scene("metro", undefined, [across]);
    const faded = BUS_TARGETS.filter((t) => (over.gaps.get(`link-${t}`)?.length ?? 0) > 0);
    expect(faded).toHaveLength(BUS_TARGETS.length);
    expect(over.gaps.get("grey")).toBeUndefined();
    const under = scene("metro", undefined, [across], true);
    expect(under.gaps.get("grey")).toHaveLength(BUS_TARGETS.length);
  });

  it("fades its links' own parts under a line over them", () => {
    const { gaps } = scene("bus", undefined, [acrossOwn]);
    expect(gaps.get("link-db3")?.length).toBe(1);
    expect(gaps.get("link-db4")?.length).toBe(1);
  });

  it("never fades its runs under its own links", () => {
    for (const mode of ["bus", "metro"] as const) {
      const { gaps, bundles } = scene(mode);
      const ids = [
        ...BUS_TARGETS.map((t) => `link-${t}`),
        ...(bundles.bundles.get(BUS_SOURCE)?.bus?.trunks ?? []).map((_, i) =>
          trunkLineId(BUS_SOURCE, i),
        ),
      ];
      for (const id of ids) expect(gaps.get(id), id).toBeUndefined();
    }
  });

  it("is the same found afresh as kept from one change to the next", () => {
    const crossings = new LineCrossings();
    for (const extra of [[across], [across, acrossOwn], [acrossOwn], []]) {
      const fields = [...busFixture(true, "bus"), ...extra];
      const nodes = readNodes(pageDoc(fields as never));
      const kept = deriveScene(nodes, crossings);
      const fresh = lineGaps(crossingLines(kept.nodes, kept.bundles), crossingGroup(kept.bundles));
      expect([...kept.gaps]).toEqual([...fresh]);
    }
  });
});
