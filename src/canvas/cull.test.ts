import { describe, expect, it } from "vitest";
import { drawExtent, overlaps, staleViews, viewBox } from "./cull";

describe("viewBox", () => {
  it("is the world box on screen, widened by the margin", () => {
    expect(viewBox({ x: -100, y: 50, zoom: 2 }, 800, 600, 0)).toEqual({
      x: 50,
      y: -25,
      width: 400,
      height: 300,
    });
    expect(viewBox({ x: 0, y: 0, zoom: 1 }, 800, 600, 100)).toEqual({
      x: -100,
      y: -100,
      width: 1000,
      height: 800,
    });
  });
});

describe("drawExtent", () => {
  const rect = { id: "r", type: "rect", x: 0, y: 0, width: 100, height: 50 } as const;
  it("covers the box with room for shadow and stroke", () => {
    const box = drawExtent(rect);
    expect(box.x).toBeLessThan(0);
    expect(box.x + box.width).toBeGreaterThan(100);
  });
  it("covers a label under people and devices", () => {
    const user = { ...rect, type: "shape", kind: "user" } as const;
    expect(drawExtent(user).y + drawExtent(user).height).toBeGreaterThan(
      drawExtent(rect).y + drawExtent(rect).height + 50,
    );
  });
  it("covers a line label moved off the line", () => {
    const line = {
      id: "l",
      type: "line",
      x1: 0,
      y1: 0,
      x2: 100,
      y2: 0,
      text: "SQL",
      labelOffset: 300,
    } as const;
    const box = drawExtent(line);
    expect(box.y + box.height).toBeGreaterThan(300);
  });
});

describe("staleViews", () => {
  // Views hidden at 0, 1000, 2000… ms, oldest first.
  const hidden = (count: number) =>
    new Map(Array.from({ length: count }, (_, i) => [`v${i}`, i * 1000]));
  const options = { keep: 3, minAge: 5000, limit: 100, inUse: new Set<string>() };

  it("keeps the most recently hidden ones", () => {
    expect(staleViews(hidden(3), 60_000, options)).toEqual({ drop: [], wait: null });
    expect(staleViews(hidden(6), 60_000, options)).toEqual({
      drop: ["v0", "v1", "v2"],
      wait: null,
    });
  });

  it("drops none hidden too recently, and says when the next one may go", () => {
    // At 7.5 s: v0–v2 have been hidden 5 s or more, v3 only 4.5 s.
    expect(staleViews(hidden(10), 7500, options)).toEqual({
      drop: ["v0", "v1", "v2"],
      wait: 500,
    });
    expect(staleViews(hidden(10), 1000, options)).toEqual({ drop: [], wait: 4000 });
  });

  it("drops at most `limit` at a time", () => {
    expect(staleViews(hidden(10), 60_000, { ...options, limit: 2 })).toEqual({
      drop: ["v0", "v1"],
      wait: null,
    });
  });

  it("never drops views in use (they count among those kept)", () => {
    const inUse = new Set(["v0", "v2"]);
    expect(staleViews(hidden(6), 60_000, { ...options, inUse })).toEqual({
      drop: ["v1", "v3", "v4"],
      wait: null,
    });
  });
});

describe("overlaps", () => {
  it("is true only for boxes that share area", () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    expect(overlaps(a, { x: 5, y: 5, width: 10, height: 10 })).toBe(true);
    expect(overlaps(a, { x: 10, y: 0, width: 10, height: 10 })).toBe(false);
    expect(overlaps(a, { x: 0, y: 20, width: 10, height: 10 })).toBe(false);
  });
});
