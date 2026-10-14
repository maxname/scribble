import { describe, expect, it } from "vitest";
import { snapToGuides } from "./guides";

const box = (x: number, y: number, width = 100, height = 40) => ({ x, y, width, height });

describe("snapToGuides", () => {
  it("lines a centre up with a neighbour's when close, closer than the grid", () => {
    const moving = box(0, 200, 60, 40);
    const target = { box: box(200, 0, 120, 40), name: "PROD" };
    // Pointer moved 228 → centre at 258, the target's centre is 260.
    const snap = snapToGuides(moving, [target], { x: 228, y: 0 }, { x: 224, y: 0 }, 6);
    expect(snap.delta.x).toBe(230);
    expect(snap.lines).toEqual([
      { axis: "x", at: 260, from: 0, to: 240, label: "PROD", near: "from" },
    ]);
  });

  it("keeps the grid when nothing is near", () => {
    const snap = snapToGuides(
      box(0, 0),
      [{ box: box(500, 500), name: "A" }],
      { x: 7, y: 9 },
      { x: 0, y: 16 },
      6,
    );
    expect(snap.delta).toEqual({ x: 0, y: 16 });
    expect(snap.lines).toEqual([]);
  });

  it("evens out the gaps between neighbours in a column", () => {
    const top = { box: box(0, 0, 100, 40), name: "A" };
    const bottom = { box: box(0, 200, 100, 40), name: "C" };
    // Room 40…200 for a 40-high box: even gaps put it at 100.
    const snap = snapToGuides(
      box(300, 97, 100, 40),
      [top, bottom],
      { x: -300, y: 0 },
      { x: -304, y: 0 },
      6,
    );
    expect(snap.delta).toEqual({ x: -300, y: 3 });
    expect(snap.gaps.map((gap) => gap.size)).toEqual([60, 60]);
  });
});
