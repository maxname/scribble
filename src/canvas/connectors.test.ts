import { seededRandom } from "@shared/testing";
import { describe, expect, it } from "vitest";
import {
  anchorPoint,
  boundaryPoint,
  channelFraction,
  channelFrame,
  channelPositions,
  cornerSides,
  facingSide,
  linesBoundTo,
  orthogonalRoute,
  portGroups,
  resolveConnectors,
  type StyledLine,
  type StyledShape,
  shapeMap,
} from "./connectors";
import type { StyledNode } from "./doc";
import type { Point } from "./geometry";
import { countCrossings, pathCrosses, RoutedSegments } from "./routing";
import { DEFAULT_STYLE } from "./style";

const shape = (
  id: string,
  x: number,
  y: number,
  type: StyledShape["type"] = "rect",
): StyledShape => ({
  id,
  type,
  x,
  y,
  width: 100,
  height: 60,
  style: DEFAULT_STYLE,
  text: "",
});

const line = (patch: Partial<StyledLine> = {}): StyledLine => ({
  id: "l",
  type: "line",
  x1: 0,
  y1: 0,
  x2: 10,
  y2: 10,
  style: DEFAULT_STYLE,
  text: "",
  ...patch,
});

const orthogonal = { ...DEFAULT_STYLE, routing: "orthogonal" } as unknown as typeof DEFAULT_STYLE;

describe("boundary and anchors", () => {
  const box = shape("a", 0, 0);

  it("finds where a ray from the centre leaves the outline", () => {
    expect(boundaryPoint(box, { x: 500, y: 30 })).toEqual({ x: 100, y: 30 });
    const corner = boundaryPoint(box, { x: 100, y: 60 });
    expect(corner.x).toBeCloseTo(100);
    expect(corner.y).toBeCloseTo(60);
  });

  it("puts anchors on the outline mid-sides, also for triangles and ellipses", () => {
    expect(anchorPoint(box, "top")).toEqual({ x: 50, y: 0 });
    expect(anchorPoint(box, "left")).toEqual({ x: 0, y: 30 });
    const triangle = shape("t", 0, 0, "triangle");
    const right = anchorPoint(triangle, "right");
    expect(right.y).toBeCloseTo(30);
    expect(right.x).toBeLessThan(100); // on the slanted edge, inside the box
    const ellipse = shape("e", 0, 0, "ellipse");
    expect(anchorPoint(ellipse, "bottom").y).toBeCloseTo(60, 0);
  });

  it("picks the side facing a point", () => {
    expect(facingSide(box, { x: 400, y: 40 })).toBe("right");
    expect(facingSide(box, { x: 50, y: -300 })).toBe("top");
  });
});

describe("resolveConnectors", () => {
  const a = shape("a", 0, 0);
  const b = shape("b", 300, 0);

  it("aims floating ends at each other's shapes", () => {
    const nodes: StyledNode[] = [
      a,
      b,
      line({ startBinding: { nodeId: "a", side: null }, endBinding: { nodeId: "b", side: null } }),
    ];
    expect(resolveConnectors(nodes)[2]).toMatchObject({ x1: 102, y1: 30, x2: 298, y2: 30 });
  });

  it("follows the shape when it moves and keeps fixed sides", () => {
    const moved = { ...b, y: 200 };
    const nodes: StyledNode[] = [
      a,
      moved,
      line({
        startBinding: { nodeId: "a", side: "bottom" },
        endBinding: { nodeId: "b", side: "top" },
      }),
    ];
    expect(resolveConnectors(nodes)[2]).toMatchObject({ x1: 50, y1: 62, x2: 350, y2: 198 });
  });

  it("falls back to the stored ends when a shape is gone", () => {
    const l = line({ startBinding: { nodeId: "missing", side: null } });
    expect(resolveConnectors([l])[0]).toMatchObject({ x1: 0, y1: 0 });
  });

  it("routes orthogonal connectors between diagonal blocks as an L", () => {
    const lower = { ...b, y: 200 };
    const nodes: StyledNode[] = [
      a,
      lower,
      line({
        style: orthogonal,
        startBinding: { nodeId: "a", side: null },
        endBinding: { nodeId: "b", side: null },
      }),
    ];
    const resolved = resolveConnectors(nodes)[2] as StyledLine;
    // Apart on both axes: out of a's right, sideways, then down into b's top (one bend).
    expect(resolved).toMatchObject({ x1: 102, y1: 30, x2: 350, y2: 198 });
    expect(resolved.points).toEqual([{ x: 350, y: 30 }]);
    const path = [{ x: 102, y: 30 }, ...(resolved.points ?? []), { x: 350, y: 198 }];
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1] as { x: number; y: number };
      const q = path[i] as { x: number; y: number };
      expect(p.x === q.x || p.y === q.y).toBe(true); // every segment axis-aligned
    }
  });

  it("lines up facing ports that are nearly opposite (no tiny step)", () => {
    const nearly = { ...b, y: 6 }; // left side's middle at y = 36, a's right at 30
    const nodes: StyledNode[] = [
      a,
      nearly,
      line({
        style: orthogonal,
        startBinding: { nodeId: "a", side: "right" },
        endBinding: { nodeId: "b", side: "left" },
      }),
    ];
    const resolved = resolveConnectors(nodes)[2] as StyledLine;
    expect(resolved.y1).toBe(30);
    expect(resolved.y2).toBe(30);
    expect(resolved.points ?? []).toEqual([]);
  });

  it("keeps a real offset (a grid step or more) as it is", () => {
    const lower = { ...b, y: 16 };
    const nodes: StyledNode[] = [
      a,
      lower,
      line({
        style: orthogonal,
        startBinding: { nodeId: "a", side: "right" },
        endBinding: { nodeId: "b", side: "left" },
      }),
    ];
    const resolved = resolveConnectors(nodes)[2] as StyledLine;
    expect(resolved.y1).toBe(30);
    expect(resolved.y2).toBe(46);
  });

  it("does not move a port onto its neighbours", () => {
    // b's left side holds two ports (y = 20 and 40); the upper connector
    // starts at y = 30 on a, 10px off — its port may move to 30 (room up to
    // 40 - 8), the lower one comes from c far below and stays.
    const c = shape("c", 0, 400);
    const nodes: StyledNode[] = [
      a,
      b,
      c,
      line({
        id: "upper",
        style: orthogonal,
        startBinding: { nodeId: "a", side: "right" },
        endBinding: { nodeId: "b", side: "left" },
      }),
      line({
        id: "lower",
        style: orthogonal,
        startBinding: { nodeId: "c", side: "right" },
        endBinding: { nodeId: "b", side: "left" },
      }),
    ];
    const resolved = resolveConnectors(nodes);
    const upper = resolved[3] as StyledLine;
    const lower = resolved[4] as StyledLine;
    expect(upper.y2).toBe(30);
    expect(lower.y2).toBe(40);
  });

  it("moves a port to save a tiny step the route takes round a neighbour", () => {
    // From a's bottom into b's right side; c sits just below b's port height,
    // so the route has to pass above c's clearance and would drop a few px
    // right before b. b's port moves up by that step instead.
    const top = shape("a", 200, 0);
    const left = shape("b", 0, 100);
    const below = shape("c", 200, 140);
    const nodes: StyledNode[] = [
      top,
      left,
      below,
      line({
        style: orthogonal,
        startBinding: { nodeId: "a", side: "bottom" },
        endBinding: { nodeId: "b", side: "right" },
      }),
    ];
    const resolved = resolveConnectors(nodes)[3] as StyledLine;
    expect(resolved.points).toHaveLength(1); // one corner, no step
    expect(resolved.y2).toBeLessThan(130); // above the middle of b's side
    expect(resolved.y2).toBeGreaterThan(100);
  });

  it("keeps an orthogonal route's shape when its shape is gone but the side is kept", () => {
    const l = line({
      style: orthogonal,
      x1: 100,
      y1: 30,
      x2: 300,
      y2: 230,
      startBinding: { nodeId: "a", side: "right" },
      endBinding: { nodeId: "deleted", side: "top" },
    });
    const resolved = resolveConnectors([a, l])[1] as StyledLine;
    // Still enters the frozen end from above: the last bend is straight above it.
    const last = resolved.points?.at(-1);
    expect(last?.x).toBe(300);
    expect(last?.y).toBeLessThan(230);
  });

  it("lists lines attached to given shapes", () => {
    const l = line({ endBinding: { nodeId: "b", side: null } });
    expect(linesBoundTo([a, b, l], new Set(["b"]))).toEqual([l]);
    expect(linesBoundTo([a, b, l], new Set(["a"]))).toEqual([]);
  });
});

describe("orthogonalRoute", () => {
  const axisAligned = (points: { x: number; y: number }[]) =>
    points.slice(1).every((q, i) => {
      const p = points[i] as { x: number; y: number };
      return p.x === q.x || p.y === q.y;
    });

  it("is straight when the sides face each other in line", () => {
    expect(orthogonalRoute({ x: 100, y: 30 }, "right", { x: 300, y: 30 }, "left")).toEqual([]);
  });

  it("makes one turn between a horizontal and a vertical side", () => {
    const start = { x: 100, y: 30 };
    const end = { x: 350, y: 200 };
    const points = orthogonalRoute(start, "right", end, "top");
    expect(axisAligned([start, ...points, end])).toBe(true);
    expect(points.length).toBeGreaterThanOrEqual(1);
  });

  it("goes round when the start side points away from the end", () => {
    const start = { x: 300, y: 30 };
    const end = { x: 0, y: 30 };
    const points = orthogonalRoute(start, "right", end, "left");
    expect(axisAligned([start, ...points, end])).toBe(true);
    expect(points[0]).toEqual({ x: 316, y: 30 }); // leaves rightwards first
  });

  it("brackets round when both sides face the same way", () => {
    // Left side of a lower box to the left side of an upper box, slightly
    // further right: out left, straight up, back in — no step half way.
    const start = { x: 445, y: 900 };
    const end = { x: 477, y: 470 };
    const points = orthogonalRoute(start, "left", end, "left");
    expect(points).toEqual([
      { x: 429, y: 900 },
      { x: 429, y: 470 },
    ]);
  });

  it("squeezes through gaps narrower than two clearances instead of crossing blocks", () => {
    // Blocks a grid row apart (30px, like the mockup's columns): the start's
    // stub ends within the clearance of the block above it, and a column of
    // blocks stands between the ends.
    const column = (x: number) => [100, 182, 264].map((y) => ({ x, y, width: 200, height: 52 }));
    const left = column(0);
    const middle = column(280);
    const target = { x: 560, y: 100, width: 200, height: 52 };
    const blocks = [...left, ...middle, target];
    const start = { x: 100, y: 264 }; // the lowest left block's top
    const end = { x: 660, y: 152 }; // the target's bottom
    const points = orthogonalRoute(start, "top", end, "bottom", blocks);
    const path = [start, ...points, end];
    expect(axisAligned(path)).toBe(true);
    // Leaves through the gap above its block, crosses no block on the way.
    const inner = path.slice(1, -1);
    expect(pathCrosses(inner, blocks)).toBe(false);
  });

  it("goes round another line when that is cheaper than crossing it", () => {
    // The plain route turns down halfway, across a short line at y = 50; going
    // down at the far end crosses nothing for a little more length.
    const other = [
      { x: 100, y: 50 },
      { x: 200, y: 50 },
    ] as const;
    const start = { x: 0, y: 0 };
    const end = { x: 300, y: 100 };
    const full = (points: { x: number; y: number }[]) => [start, ...points, end];
    const plain = orthogonalRoute(start, "right", end, "left");
    const avoiding = orthogonalRoute(start, "right", end, "left", [], undefined, [other]);
    expect(countCrossings(full(plain), [other])).toBe(1);
    expect(countCrossings(full(avoiding), [other])).toBe(0);
  });

  it("keeps the plain route when going round would cost more than a crossing", () => {
    const long = [
      { x: 100, y: -400 },
      { x: 100, y: 500 },
    ] as const;
    const start = { x: 0, y: 0 };
    const end = { x: 300, y: 100 };
    expect(orthogonalRoute(start, "right", end, "left", [], undefined, [long])).toEqual(
      orthogonalRoute(start, "right", end, "left"),
    );
  });

  it("handles free ends", () => {
    const start = { x: 0, y: 0 };
    const end = { x: 200, y: 100 };
    const points = orthogonalRoute(start, null, end, null);
    expect(axisAligned([start, ...points, end])).toBe(true);
  });

  it("routes with the lines routed before looked up by place as with all of them", () => {
    const next = seededRandom(13);
    const coord = () => Math.round(next() * 60) * 16;
    const sides = [null, "top", "right", "bottom", "left"] as const;
    const routed = new RoutedSegments();
    const all: [Point, Point][] = [];
    for (let i = 0; i < 300; i++) {
      const start = { x: coord(), y: coord() };
      const end = { x: coord(), y: coord() };
      const startSide = sides[Math.floor(next() * sides.length)] ?? null;
      const endSide = sides[Math.floor(next() * sides.length)] ?? null;
      const obstacles = Array.from({ length: Math.floor(next() * 3) }, () => ({
        x: coord(),
        y: coord(),
        width: 64,
        height: 48,
      }));
      const preferred = next() < 0.2 ? { y: coord() } : {};
      const points = orthogonalRoute(
        start,
        startSide,
        end,
        endSide,
        obstacles,
        undefined,
        routed,
        preferred,
      );
      expect(points).toEqual(
        orthogonalRoute(start, startSide, end, endSide, obstacles, undefined, all, preferred),
      );
      // The shapes gathered as far as the route needs them: those within
      // the clearance of one of its segments.
      const near = (path: readonly Point[]) =>
        obstacles.filter((box) =>
          path.slice(1).some((q, k) => {
            const p = path[k] as Point;
            return (
              Math.max(p.x, q.x) >= box.x - 16 &&
              Math.min(p.x, q.x) <= box.x + box.width + 16 &&
              Math.max(p.y, q.y) >= box.y - 16 &&
              Math.min(p.y, q.y) <= box.y + box.height + 16
            );
          }),
        );
      expect(
        orthogonalRoute(
          start,
          startSide,
          end,
          endSide,
          { near, all: () => obstacles },
          undefined,
          routed,
          preferred,
        ),
      ).toEqual(points);
      const path = [start, ...points, end];
      for (let k = 1; k < path.length; k++) {
        routed.add(path[k - 1] as Point, path[k] as Point);
        all.push([path[k - 1] as Point, path[k] as Point]);
      }
    }
  });
});

describe("ports", () => {
  const hub = shape("hub", 0, 0); // right side x = 100, y 0..60
  const up = shape("up", 300, -200);
  const down = shape("down", 300, 200);
  const toHub = (id: string, target: string, side: "right" | null, order?: number): StyledLine =>
    line({
      id,
      style: orthogonal,
      startBinding: { nodeId: "hub", side, ...(order !== undefined && { order }) },
      endBinding: { nodeId: target, side: "left" },
    });

  it("puts a single connector in the middle of its side", () => {
    const resolved = resolveConnectors([hub, up, toHub("a", "up", "right")])[2] as StyledLine;
    expect(resolved).toMatchObject({ x1: 102, y1: 30 });
  });

  it("spreads two connectors at 1/3 and 2/3, ordered by their targets", () => {
    const nodes: StyledNode[] = [
      hub,
      up,
      down,
      toHub("toDown", "down", "right"),
      toHub("toUp", "up", "right"),
    ];
    const resolved = resolveConnectors(nodes);
    expect(resolved[4]).toMatchObject({ x1: 102, y1: 20 }); // to the upper target: upper slot
    expect(resolved[3]).toMatchObject({ x1: 102, y1: 40 });
  });

  it("follows a hand-set order over the automatic one", () => {
    const nodes: StyledNode[] = [
      hub,
      up,
      down,
      toHub("toDown", "down", "right", 0),
      toHub("toUp", "up", "right", 1),
    ];
    const resolved = resolveConnectors(nodes);
    expect(resolved[3]).toMatchObject({ y1: 20 });
    expect(resolved[4]).toMatchObject({ y1: 40 });
    const group = portGroups(nodes).get("hub|right");
    expect(group?.map((p) => p.lineId)).toEqual(["toDown", "toUp"]);
  });

  it("counts floating orthogonal ends on the side they use", () => {
    const nearUp = shape("up", 300, -40);
    const nearDown = shape("down", 300, 100);
    const nodes: StyledNode[] = [
      hub,
      nearUp,
      nearDown,
      toHub("x", "down", null),
      toHub("y", "up", null),
    ];
    // Both targets are clearly to the right: both float onto hub's right side.
    expect(portGroups(nodes).get("hub|right")?.length).toBe(2);
  });
});

describe("attach gap", () => {
  it("stops attached ends 1px outside the shape's border", () => {
    const a = shape("a", 0, 0);
    const thick = { ...shape("b", 300, 0), style: { ...DEFAULT_STYLE, strokeWidth: 6 } };
    const l = line({
      startBinding: { nodeId: "a", side: "right" },
      endBinding: { nodeId: "b", side: "left" },
    });
    // Border 2 → 1 + 1; border 6 → 3 + 1.
    expect(resolveConnectors([a, thick, l])[2]).toMatchObject({ x1: 102, x2: 296 });
  });
});

describe("channels", () => {
  it("staggers where connectors from one side turn, so they do not overlap", () => {
    const hub = shape("hub", 0, 0);
    const near = shape("near", 300, 150);
    const far = shape("far", 300, 300);
    const to = (id: string, target: string): StyledLine =>
      line({
        id,
        style: orthogonal,
        startBinding: { nodeId: "hub", side: "right" },
        endBinding: { nodeId: target, side: "left" },
      });
    const resolved = resolveConnectors([hub, near, far, to("a", "near"), to("b", "far")]);
    const turnX = (l: StyledNode) => ((l as StyledLine).points ?? [])[0]?.x ?? 0;
    // Both head down; the upper port (to the nearer target) turns later.
    expect(turnX(resolved[3] as StyledNode)).not.toBe(turnX(resolved[4] as StyledNode));
    expect(turnX(resolved[3] as StyledNode)).toBeGreaterThan(turnX(resolved[4] as StyledNode));
  });
});

describe("obstacle avoidance", () => {
  const left = shape("left", 0, 0);
  const right = shape("right", 400, 0);
  const blocker = shape("blocker", 200, -20); // between them, across y = 30

  const connector = line({
    style: orthogonal,
    startBinding: { nodeId: "left", side: "right" },
    endBinding: { nodeId: "right", side: "left" },
  });
  const pathOf = (l: StyledLine) => [
    { x: l.x1, y: l.y1 },
    ...(l.points ?? []),
    { x: l.x2, y: l.y2 },
  ];

  describe("blocks stacked closer than two stubs", () => {
    // 100 × 60 blocks one above the other, `gap` px apart, bound by floating
    // ends (the mockup's ETL chain: 26.5 px apart).
    const stacked = (gap: number, shift = 0) => {
      const top = shape("top", 0, 0);
      const bottom = shape("bottom", shift, 60 + gap);
      const link = line({
        style: orthogonal,
        x1: 50,
        y1: 30,
        x2: 50 + shift,
        y2: 90 + gap,
        startBinding: { nodeId: "top", side: null },
        endBinding: { nodeId: "bottom", side: null },
      });
      return resolveConnectors([top, bottom, link])[2] as StyledLine;
    };

    it("goes straight down instead of looping round a block", () => {
      for (const gap of [8, 16, 26.5]) {
        const resolved = stacked(gap);
        expect(resolved.points).toEqual([]);
        // The ends at the facing sides (a small attach gap off them).
        expect(resolved.y1).toBeGreaterThanOrEqual(60);
        expect(resolved.y2).toBeLessThanOrEqual(60 + gap);
        expect(resolved.y1).toBeLessThan(resolved.y2);
      }
    });

    it("steps across in the middle of the gap when the ends are not in line", () => {
      const resolved = stacked(24, 32);
      const path = pathOf(resolved);
      // Down, across at the gap's middle, down: never above or below the gap.
      expect(resolved.points).toEqual([
        { x: resolved.x1, y: 72 },
        { x: resolved.x2, y: 72 },
      ]);
      for (const p of path) expect(p.y).toBeGreaterThanOrEqual(60);
      for (const p of path) expect(p.y).toBeLessThanOrEqual(84);
    });

    it("keeps full stubs once the gap fits them", () => {
      const resolved = stacked(48, 32);
      expect(resolved.points).toEqual([
        { x: resolved.x1, y: 84 },
        { x: resolved.x2, y: 84 },
      ]);
    });
  });

  it("keeps the straight route when nothing is in the way", () => {
    const resolved = resolveConnectors([left, right, connector])[2] as StyledLine;
    expect(resolved.points).toEqual([]);
  });

  it("routes round a shape in the way", () => {
    const resolved = resolveConnectors([left, right, blocker, connector])[3] as StyledLine;
    const box = { x: blocker.x, y: blocker.y, width: blocker.width, height: blocker.height };
    const path = pathOf(resolved);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1] as { x: number; y: number };
      const b = path[i] as { x: number; y: number };
      const crosses =
        a.y === b.y
          ? a.y > box.y &&
            a.y < box.y + box.height &&
            Math.max(a.x, b.x) > box.x &&
            Math.min(a.x, b.x) < box.x + box.width
          : a.x > box.x &&
            a.x < box.x + box.width &&
            Math.max(a.y, b.y) > box.y &&
            Math.min(a.y, b.y) < box.y + box.height;
      expect(crosses).toBe(false);
    }
    expect((resolved.points ?? []).length).toBeGreaterThan(0);
  });

  it("does not treat a zone holding an end as an obstacle", () => {
    const zone = { ...shape("zone", -50, -50), width: 250, height: 200 }; // holds `left`, reaches x = 200
    const resolved = resolveConnectors([zone, left, right, connector])[3] as StyledLine;
    expect(resolved.points).toEqual([]); // straight out through the zone's border
  });
});

describe("placed runs (channels)", () => {
  // a at x 0..100, b at x 300..400 lower down: a Z route right → left.
  const a = shape("a", 0, 0);
  const b = shape("b", 300, 200);
  const z = (channels?: { x?: number; y?: number }) =>
    line({
      style: orthogonal,
      startBinding: { nodeId: "a", side: "right" },
      endBinding: { nodeId: "b", side: "left" },
      ...(channels && { channels }),
    });
  const verticalX = (resolved: StyledLine) => {
    const path = [
      { x: resolved.x1, y: resolved.y1 },
      ...(resolved.points ?? []),
      { x: resolved.x2, y: resolved.y2 },
    ];
    const run = path
      .slice(1)
      .findIndex(
        (p, i) => p.x === (path[i] as { x: number }).x && p.y !== (path[i] as { y: number }).y,
      );
    return (path[run] as { x: number }).x;
  };

  it("measures channels against the box round both shapes", () => {
    const shapes = shapeMap([a, b]);
    expect(channelFrame(z(), shapes)).toEqual({ x: [0, 400], y: [0, 260] });
    expect(channelFraction(z(), shapes, "x", 160)).toBe(0.4);
    expect(channelPositions(z({ x: 0.4 }), shapes)).toEqual({ x: 160 });
  });

  it("puts the middle run where it was placed instead of halfway", () => {
    expect(verticalX(resolveConnectors([a, b, z()])[2] as StyledLine)).toBe(200);
    expect(verticalX(resolveConnectors([a, b, z({ x: 0.4 })])[2] as StyledLine)).toBe(160);
  });

  it("keeps the run's place relative to the shapes when they move", () => {
    const farther = { ...b, x: 700 }; // frame 0..800: 0.4 → 320
    expect(verticalX(resolveConnectors([a, farther, z({ x: 0.4 })])[2] as StyledLine)).toBe(320);
  });

  it("keeps a placed run between the stub ends (no doubling back)", () => {
    // 0.1 → x 40, inside a: clamped to the start's stub end (102 + 16).
    expect(verticalX(resolveConnectors([a, b, z({ x: 0.1 })])[2] as StyledLine)).toBe(118);
  });

  it("lets a bracket go further out but not in", () => {
    const below = shape("b", 0, 200);
    const bracket = (channels?: { x?: number }) =>
      line({
        style: orthogonal,
        startBinding: { nodeId: "a", side: "right" },
        endBinding: { nodeId: "b", side: "right" },
        ...(channels && { channels }),
      });
    const plain = verticalX(resolveConnectors([a, below, bracket()])[2] as StyledLine);
    // Frame x 0..100: 1.5 → 150, further out than the plain 118.
    expect(verticalX(resolveConnectors([a, below, bracket({ x: 1.5 })])[2] as StyledLine)).toBe(
      150,
    );
    expect(verticalX(resolveConnectors([a, below, bracket({ x: 0.5 })])[2] as StyledLine)).toBe(
      plain,
    );
  });

  it("keeps a placed run even where it crosses another line", () => {
    const other = { x: 160, y: -1000 };
    const wall = [other, { x: 160, y: 1000 }] as const;
    const start = { x: 102, y: 30 };
    const end = { x: 298, y: 230 };
    // At x = 240 the run is right of the wall; the horizontals cross it anyway.
    const placed = orthogonalRoute(start, "right", end, "left", [], undefined, [wall], { x: 240 });
    expect(placed.some((p) => p.x === 240)).toBe(true);
  });
});

describe("cornerSides", () => {
  const box = (x: number, y: number, width = 120, height = 40) => ({ x, y, width, height });

  it("goes sideways first, then into the near edge (the design's 3.6)", () => {
    // «Заявка» → «Проверить заказ»: right, then down into its top.
    expect(cornerSides(box(171, 66), box(266, 263, 150, 46))).toEqual({
      start: "right",
      end: "top",
    });
    // «Ручная проверка» back up to «Проверить заказ»: left, then up into its bottom.
    expect(cornerSides(box(479, 489, 150, 46), box(266, 263, 150, 46))).toEqual({
      start: "left",
      end: "bottom",
    });
  });

  it("goes down first when sideways leaves no stub before the turn", () => {
    // b's middle only 8 past a's right edge: down out of a, then into b's left.
    expect(cornerSides(box(0, 0, 100, 40), box(102, 200, 12, 40))).toEqual({
      start: "bottom",
      end: "left",
    });
  });

  it("leaves blocks with no room for an L to the facing sides", () => {
    expect(cornerSides(box(0, 0), box(60, 200))).toBeNull();
    expect(cornerSides(box(0, 0), box(300, 20))).toBeNull();
  });
});
