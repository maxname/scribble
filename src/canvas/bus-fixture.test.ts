// The bus on the sheet it once went wrong on (bus-fixture.ts): six links from
// a block in a tall column to blocks in three rectangles stacked on its left.
import { pageDoc } from "@shared/page-doc";
import { describe, expect, it } from "vitest";
import { bundleRoutes } from "./bundle";
import { BUS_CONTOURS, BUS_SOURCE, BUS_TARGETS, busFixture } from "./bus-fixture";
import { readNodes, type StyledNode } from "./doc";
import { frameTree } from "./frames";
import { type Box, GRID, nodeBounds, type Point } from "./geometry";
import { drawnGaps, forksThroughSpine, squareJoins } from "./testing";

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
