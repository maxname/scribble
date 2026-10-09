import { describe, expect, it } from "vitest";
import { ellipsePath, parsePath, rectPath } from "./svg-path";

const bounds = (points: { x: number; y: number }[]) => ({
  minX: Math.min(...points.map((p) => p.x)),
  maxX: Math.max(...points.map((p) => p.x)),
  minY: Math.min(...points.map((p) => p.y)),
  maxY: Math.max(...points.map((p) => p.y)),
});

describe("parsePath", () => {
  it("reads lines, relative moves and closing", () => {
    const [a, b] = parsePath("M22 25.3h76M22 46.6h76");
    expect(a).toEqual({
      points: [
        { x: 22, y: 25.3 },
        { x: 98, y: 25.3 },
      ],
      closed: false,
    });
    expect(b?.points[1]).toEqual({ x: 98, y: 46.6 });
    const [diamond] = parsePath("M60 4l52 32-52 32L8 36z");
    expect(diamond?.closed).toBe(true);
    expect(diamond?.points).toEqual([
      { x: 60, y: 4 },
      { x: 112, y: 36 },
      { x: 60, y: 68 },
      { x: 8, y: 36 },
    ]);
  });

  it("samples curves and arcs onto their ends", () => {
    const [body] = parsePath("M10 14v44c0 5.5 22.4 10 50 10s50-4.5 50-10V14");
    const b = bounds(body?.points ?? []);
    expect(b).toMatchObject({ minX: 10, maxX: 110, minY: 14 });
    expect(b.maxY).toBeCloseTo(68, 0);
    const [circle] = parsePath(ellipsePath(60, 22, 14));
    const c = bounds(circle?.points ?? []);
    expect(c.minX).toBeCloseTo(46);
    expect(c.maxX).toBeCloseTo(74);
    expect(c.minY).toBeCloseTo(8, 0);
    expect(c.maxY).toBeCloseTo(36, 0);
  });

  it("draws rounded rectangles within their box", () => {
    const [rect] = parsePath(rectPath(22, 4, 76, 64, 4));
    expect(bounds(rect?.points ?? [])).toEqual({ minX: 22, maxX: 98, minY: 4, maxY: 68 });
  });
});
