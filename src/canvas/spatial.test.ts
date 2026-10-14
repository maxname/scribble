import { seededRandom } from "@shared/testing";
import { describe, expect, it } from "vitest";
import { BoxGrid } from "./spatial";

type Box4 = [number, number, number, number];
const meets = (a: Box4, b: Box4) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

describe("BoxGrid", () => {
  it("finds every box meeting the asked one, ascending and once", () => {
    const next = seededRandom(7);
    for (const size of [16, 100, 1000]) {
      const boxes: Box4[] = Array.from({ length: 400 }, () => {
        const x = (next() - 0.5) * 5000;
        const y = (next() - 0.5) * 5000;
        // Mostly small, some across much of the area (kept aside).
        const w = next() < 0.05 ? next() * 4000 : next() * 300;
        const h = next() < 0.05 ? next() * 4000 : next() * 300;
        return [x, y, x + w, y + h];
      });
      const grid = new BoxGrid(size);
      boxes.forEach(([x1, y1, x2, y2], i) => {
        grid.add(i, x1, y1, x2, y2);
      });
      for (let k = 0; k < 200; k++) {
        const x = (next() - 0.5) * 6000;
        const y = (next() - 0.5) * 6000;
        const asked: Box4 = [x, y, x + next() * 800, y + next() * 800];
        const found = grid.near(...asked);
        expect([...found].sort((a, b) => a - b)).toEqual(found);
        expect(new Set(found).size).toBe(found.length);
        const expected = boxes.flatMap((box, i) => (meets(box, asked) ? [i] : []));
        expect(found.filter((i) => meets(boxes[i] as Box4, asked))).toEqual(expected);
      }
    }
  });

  it("visits the same boxes as it finds, each once, and bounds them by its load", () => {
    const next = seededRandom(3);
    const grid = new BoxGrid(100);
    const boxes: Box4[] = Array.from({ length: 300 }, () => {
      const x = (next() - 0.5) * 3000;
      const y = (next() - 0.5) * 3000;
      const w = next() < 0.05 ? 5000 : next() * 300;
      return [x, y, x + w, y + next() * 300];
    });
    boxes.forEach(([x1, y1, x2, y2], i) => {
      grid.add(i, x1, y1, x2, y2);
    });
    for (let k = 0; k < 100; k++) {
      const x = (next() - 0.5) * 4000;
      const y = (next() - 0.5) * 4000;
      const asked: Box4 = [x, y, x + next() * 2000, y + next() * 2000];
      const visited: number[] = [];
      grid.visit(...asked, (id) => {
        visited.push(id);
      });
      expect(visited.sort((a, b) => a - b)).toEqual(grid.near(...asked));
      expect(grid.load(...asked)).toBeGreaterThanOrEqual(visited.length);
    }
    // Asked about more cells than there are, and with nothing kept.
    expect(grid.load(-1e7, -1e7, 1e7, 1e7)).toBeGreaterThanOrEqual(boxes.length);
    expect(new BoxGrid(10).load(0, 0, 100, 100)).toBe(0);
  });

  it("counts touching edges and points as meeting", () => {
    const grid = new BoxGrid(64);
    grid.add(0, 0, 0, 64, 64);
    grid.add(1, 64, 64, 64, 64);
    expect(grid.near(64, 64, 64, 64)).toEqual([0, 1]);
    expect(grid.near(-10, -10, 0, 0)).toEqual([0]);
  });

  it("keeps far-off boxes findable", () => {
    const grid = new BoxGrid(32);
    grid.add(0, 1e9, 1e9, 1e9 + 10, 1e9 + 10);
    grid.add(1, -1e9, 5, -1e9 + 10, 15);
    expect(grid.near(1e9, 1e9, 1e9 + 1, 1e9 + 1)).toContain(0);
    expect(grid.near(-1e9 - 5, 0, -1e9 + 5, 10)).toContain(1);
  });

  it("answers big lookups by going through the cells there are", () => {
    const grid = new BoxGrid(10);
    grid.add(0, 0, 0, 5, 5);
    grid.add(1, 500, 500, 505, 505);
    grid.add(2, -300, 900, -295, 905);
    expect(grid.near(-1e6, -1e6, 1e6, 1e6)).toEqual([0, 1, 2]);
    expect(grid.near(-1e6, -1e6, 100, 100)).toEqual([0]);
  });
});
