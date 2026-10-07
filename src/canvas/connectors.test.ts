import { describe, expect, it } from "vitest";
import {
  anchorPoint,
  boundaryPoint,
  facingSide,
  linesBoundTo,
  orthogonalRoute,
  resolveConnectors,
  type StyledLine,
  type StyledShape,
} from "./connectors";
import type { StyledNode } from "./doc";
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
    expect(resolveConnectors(nodes)[2]).toMatchObject({ x1: 100, y1: 30, x2: 300, y2: 30 });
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
    expect(resolveConnectors(nodes)[2]).toMatchObject({ x1: 50, y1: 60, x2: 350, y2: 200 });
  });

  it("falls back to the stored ends when a shape is gone", () => {
    const l = line({ startBinding: { nodeId: "missing", side: null } });
    expect(resolveConnectors([l])[0]).toMatchObject({ x1: 0, y1: 0 });
  });

  it("routes orthogonal connectors between facing sides", () => {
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
    // Relative to their size the shapes are further apart vertically: a's bottom → b's top.
    expect(resolved).toMatchObject({ x1: 50, y1: 60, x2: 350, y2: 200 });
    const path = [{ x: 50, y: 60 }, ...(resolved.points ?? []), { x: 350, y: 200 }];
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1] as { x: number; y: number };
      const q = path[i] as { x: number; y: number };
      expect(p.x === q.x || p.y === q.y).toBe(true); // every segment axis-aligned
    }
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

  it("handles free ends", () => {
    const start = { x: 0, y: 0 };
    const end = { x: 200, y: 100 };
    const points = orthogonalRoute(start, null, end, null);
    expect(axisAligned([start, ...points, end])).toBe(true);
  });
});
