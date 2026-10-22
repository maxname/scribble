import { describe, expect, it } from "vitest";
import type { Box } from "./geometry";
import {
  type LayoutRect,
  rowsHeight,
  rowsLayout,
  type TreemapItem,
  treemapAreas,
  treemapLayout,
} from "./treemap";

const items = (weights: number[]): TreemapItem[] =>
  weights.map((weight, i) => ({ id: `t${i}`, weight }));

const NO_MIN = { width: 0, height: 0 };

const area = (r: LayoutRect) => r.width * r.height;
const aspect = (r: LayoutRect) => Math.max(r.width / r.height, r.height / r.width);
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function overlapArea(a: LayoutRect, b: LayoutRect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

// Whole pixels, inside the box, no overlaps, at least `gap` apart.
function expectTiling(box: Box, rects: LayoutRect[], gap: number) {
  for (const r of rects) {
    for (const v of [r.x, r.y, r.width, r.height]) expect(Number.isInteger(v)).toBe(true);
    expect(r.width).toBeGreaterThanOrEqual(0);
    expect(r.height).toBeGreaterThanOrEqual(0);
    expect(r.x).toBeGreaterThanOrEqual(box.x);
    expect(r.y).toBeGreaterThanOrEqual(box.y);
    expect(r.x + r.width).toBeLessThanOrEqual(box.x + box.width);
    expect(r.y + r.height).toBeLessThanOrEqual(box.y + box.height);
  }
  rects.forEach((a, i) => {
    for (const b of rects.slice(i + 1)) {
      if (area(a) === 0 || area(b) === 0) continue;
      expect(overlapArea(a, b)).toBe(0);
      const apartX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
      const apartY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
      expect(Math.max(apartX, apartY)).toBeGreaterThanOrEqual(gap);
    }
  });
}

// Each tile with half the gap round it: together they are the box grown by
// the gap, exactly.
function expectExactFill(box: Box, rects: LayoutRect[], gap: number) {
  const total = rects.reduce((sum, r) => sum + (r.width + gap) * (r.height + gap), 0);
  expect(total).toBe((box.width + gap) * (box.height + gap));
  expect(Math.min(...rects.map((r) => r.x))).toBe(box.x);
  expect(Math.min(...rects.map((r) => r.y))).toBe(box.y);
  expect(Math.max(...rects.map((r) => r.x + r.width))).toBe(box.x + box.width);
  expect(Math.max(...rects.map((r) => r.y + r.height))).toBe(box.y + box.height);
}

// The naive layout: the box cut into vertical slices by weight.
function sliceAndDice(box: Box, weights: number[]): LayoutRect[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  let x = box.x;
  return weights.map((w, i) => {
    const width = (w / sum) * box.width;
    const rect = { id: `t${i}`, x, y: box.y, width, height: box.height };
    x += width;
    return rect;
  });
}

const WEIGHTS = [34, 3, 21, 8, 55, 1, 13, 5, 2, 89, 8, 3, 21, 1, 13, 34, 2, 5, 1, 3];

describe("treemapAreas", () => {
  it("shares the total by weight", () => {
    expect(treemapAreas([3, 1], 400, 0)).toEqual([300, 100]);
    expect(treemapAreas([], 400, 0)).toEqual([]);
  });

  it("gives each item at least the minimum, the rest by weight", () => {
    expect(treemapAreas([100, 1, 1], 1000, 100)).toEqual([800, 100, 100]);
    // The second falls under the minimum only once the third took its own.
    const areas = treemapAreas([100, 10, 1], 1000, 150);
    expect(areas).toEqual([700, 150, 150]);
  });

  it("shares equally when every weight is 0 or there is no room for the minimums", () => {
    expect(treemapAreas([0, 0, 0, 0], 400, 0)).toEqual([100, 100, 100, 100]);
    expect(treemapAreas([5, 1], 100, 80)).toEqual([50, 50]);
    expect(treemapAreas([Number.NaN, -3, Number.POSITIVE_INFINITY], 300, 0)).toEqual([
      100, 100, 100,
    ]);
    expect(treemapAreas([1, 2], 0, 10)).toEqual([0, 0]);
  });
});

describe("treemapLayout", () => {
  const box = { x: 40, y: 24, width: 800, height: 600 };

  it("lays out nothing for no items and fills the box with one", () => {
    expect(treemapLayout(box, [], { gap: 8, minSize: NO_MIN })).toEqual([]);
    expect(treemapLayout(box, [{ id: "a", weight: 3 }], { gap: 8, minSize: NO_MIN })).toEqual([
      { id: "a", ...box },
    ]);
  });

  it("squarifies the paper's example", () => {
    // Bruls et al.: 6, 6, 4, 3, 2, 2, 1 in a 6 × 4 rectangle, here ×100.
    const rects = treemapLayout(
      { x: 0, y: 0, width: 600, height: 400 },
      items([6, 6, 4, 3, 2, 2, 1]),
      { gap: 0, minSize: NO_MIN },
    );
    expect(rects[0]).toEqual({ id: "t0", x: 0, y: 0, width: 300, height: 200 });
    expect(rects[1]).toEqual({ id: "t1", x: 0, y: 200, width: 300, height: 200 });
    // 4 and 3 share a row on top of the rest.
    expect(rects[2]).toMatchObject({ x: 300, y: 0, height: 233 });
    expect(rects[3]).toMatchObject({ y: 0, height: 233 });
    expect((rects[2]?.x ?? 0) + (rects[2]?.width ?? 0)).toBe(rects[3]?.x);
    expectExactFill({ x: 0, y: 0, width: 600, height: 400 }, rects, 0);
  });

  it("gives areas in proportion to the weights and fills the box exactly", () => {
    const rects = treemapLayout(box, items(WEIGHTS), { gap: 0, minSize: NO_MIN });
    expect(rects.map((r) => r.id)).toEqual(WEIGHTS.map((_, i) => `t${i}`));
    expectTiling(box, rects, 0);
    expectExactFill(box, rects, 0);
    const total = WEIGHTS.reduce((a, b) => a + b, 0);
    rects.forEach((r, i) => {
      const share = (WEIGHTS[i] as number) / total;
      expect(Math.abs(area(r) / (box.width * box.height) - share)).toBeLessThan(0.003);
    });
  });

  it("keeps tiles the gap apart and the outer ones on the box's edges", () => {
    for (const gap of [1, 6, 8, 13]) {
      const rects = treemapLayout(box, items(WEIGHTS), { gap, minSize: NO_MIN });
      expectTiling(box, rects, gap);
      expectExactFill(box, rects, gap);
    }
  });

  it("makes squarer tiles than slicing", () => {
    const squarified = treemapLayout(box, items(WEIGHTS), { gap: 0, minSize: NO_MIN });
    const sliced = sliceAndDice(box, WEIGHTS);
    expect(mean(squarified.map(aspect))).toBeLessThan(mean(sliced.map(aspect)) / 10);
    expect(mean(squarified.map(aspect))).toBeLessThan(2.5);
    expect(Math.max(...squarified.map(aspect))).toBeLessThan(6);
  });

  it("leaves room for a name in tiles of zero or tiny weight", () => {
    const minSize = { width: 64, height: 32 };
    const rects = treemapLayout({ x: 0, y: 0, width: 480, height: 320 }, items([1000, 1, 0, 0.5]), {
      gap: 4,
      minSize,
    });
    expectTiling({ x: 0, y: 0, width: 480, height: 320 }, rects, 4);
    for (const r of rects.slice(1)) {
      // The area held, up to rounding.
      expect((r.width + 4) * (r.height + 4)).toBeGreaterThanOrEqual(68 * 36 - 2 * (68 + 36));
    }
    // Without a minimum, weight 0 gets no room.
    const bare = treemapLayout({ x: 0, y: 0, width: 480, height: 320 }, items([10, 0]), {
      gap: 0,
      minSize: NO_MIN,
    });
    expect(area(bare[1] as LayoutRect)).toBe(0);
  });

  it("shares the box equally when every weight is 0", () => {
    const rects = treemapLayout({ x: 0, y: 0, width: 400, height: 400 }, items([0, 0, 0, 0]), {
      gap: 0,
      minSize: NO_MIN,
    });
    expect(rects.map(area)).toEqual([40000, 40000, 40000, 40000]);
  });

  it("degrades in a box too small", () => {
    const small = { x: 10, y: 10, width: 50, height: 30 };
    const rects = treemapLayout(small, items([5, 4, 3, 2, 1, 1, 1, 1, 1, 1]), {
      gap: 4,
      minSize: { width: 64, height: 32 },
    });
    expect(rects).toHaveLength(10);
    expectTiling(small, rects, 4);
    // No room at all: tiles of size 0 in the box.
    const none = treemapLayout({ x: 5, y: 5, width: 0, height: 40 }, items([1, 2]), {
      gap: 8,
      minSize: NO_MIN,
    });
    expect(none.map((r) => [r.x, r.width])).toEqual([
      [5, 0],
      [5, 0],
    ]);
    // A fractional box is snapped to whole pixels.
    const snapped = treemapLayout({ x: 0.4, y: 0.6, width: 99.8, height: 50.2 }, items([1]), {
      gap: 0,
      minSize: NO_MIN,
    });
    expect(snapped).toEqual([{ id: "t0", x: 0, y: 1, width: 100, height: 50 }]);
  });

  it("is deterministic, the items' order breaking ties", () => {
    const options = { gap: 8, minSize: { width: 48, height: 24 } };
    expect(treemapLayout(box, items(WEIGHTS), options)).toEqual(
      treemapLayout(box, items(WEIGHTS), options),
    );
    const [a, b] = treemapLayout({ x: 0, y: 0, width: 200, height: 100 }, items([5, 5]), {
      gap: 0,
      minSize: NO_MIN,
    });
    expect(a).toEqual({ id: "t0", x: 0, y: 0, width: 100, height: 100 });
    expect(b).toEqual({ id: "t1", x: 100, y: 0, width: 100, height: 100 });
  });

  it("keeps the tiles in place when a weight changes a little", () => {
    const options = { gap: 8, minSize: NO_MIN };
    const before = treemapLayout(box, items(WEIGHTS), options);
    const changed = [...WEIGHTS];
    changed[3] = (changed[3] as number) * 1.03;
    const after = treemapLayout(box, items(changed), options);
    const reading = (rects: LayoutRect[]) =>
      [...rects]
        .sort((p, q) => p.y + p.height / 2 - (q.y + q.height / 2) || p.x - q.x)
        .map((r) => r.id);
    const byColumn = (rects: LayoutRect[]) =>
      [...rects]
        .sort((p, q) => p.x + p.width / 2 - (q.x + q.width / 2) || p.y - q.y)
        .map((r) => r.id);
    expect(reading(after)).toEqual(reading(before));
    expect(byColumn(after)).toEqual(byColumn(before));
    after.forEach((r, i) => {
      const was = before[i] as LayoutRect;
      expect(Math.abs(r.x - was.x) + Math.abs(r.y - was.y)).toBeLessThan(12);
    });
  });
});

describe("rowsLayout", () => {
  const rows = [
    { id: "a", height: 100 },
    { id: "b", height: 50 },
    { id: "c", height: 80 },
  ];

  it("stacks full-width bands, the last taking what is left", () => {
    expect(rowsLayout({ x: 16, y: 32, width: 500, height: 400 }, rows, 10)).toEqual([
      { id: "a", x: 16, y: 32, width: 500, height: 100 },
      { id: "b", x: 16, y: 142, width: 500, height: 50 },
      { id: "c", x: 16, y: 202, width: 500, height: 230 },
    ]);
  });

  it("keeps the requested heights in a box too short", () => {
    const bands = rowsLayout({ x: 0, y: 0, width: 300, height: 100 }, rows, 10);
    expect(bands.map((b) => [b.y, b.height])).toEqual([
      [0, 100],
      [110, 50],
      [170, 80],
    ]);
    expect(rowsHeight(rows, 10)).toBe(250);
  });

  it("rounds to whole pixels and ignores bad heights", () => {
    const bands = rowsLayout(
      { x: 0.4, y: 0, width: 99.7, height: 60 },
      [
        { id: "a", height: 20.4 },
        { id: "b", height: -5 },
        { id: "c", height: Number.NaN },
      ],
      0,
    );
    expect(bands).toEqual([
      { id: "a", x: 0, y: 0, width: 100, height: 20 },
      { id: "b", x: 0, y: 20, width: 100, height: 0 },
      { id: "c", x: 0, y: 20, width: 100, height: 40 },
    ]);
    expect(rowsLayout({ x: 0, y: 0, width: 10, height: 10 }, [], 4)).toEqual([]);
    expect(rowsHeight([], 4)).toBe(0);
  });
});
