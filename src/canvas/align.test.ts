import { describe, expect, it } from "vitest";
import { alignDeltas, countLabel, distributeDeltas, scaleBox, scaleNodes } from "./align";
import type { CanvasNode } from "./geometry";

const a = { x: 0, y: 0, width: 64, height: 32 };
const b = { x: 96, y: 48, width: 32, height: 64 };
const c = { x: 320, y: 16, width: 96, height: 32 };

describe("alignDeltas", () => {
  it("lines boxes up on the common edges", () => {
    expect(alignDeltas([a, b, c], "left")).toEqual([
      { x: 0, y: 0 },
      { x: -96, y: 0 },
      { x: -320, y: 0 },
    ]);
    expect(alignDeltas([a, b, c], "bottom").map((d) => d.y)).toEqual([80, 0, 64]);
  });

  it("centres on the common centre line, on the grid", () => {
    // Common box 0..416: centre 208.
    expect(alignDeltas([a, b, c], "hcenter").map((d) => d.x)).toEqual([176, 96, -160]);
  });

  it("leaves a single box alone", () => {
    expect(alignDeltas([a], "right")).toEqual([{ x: 0, y: 0 }]);
  });
});

describe("distributeDeltas", () => {
  it("evens the gaps, keeping the outer boxes", () => {
    // Span 0..416, sizes 64+32+96 = 192, gap (416-192)/2 = 112: b goes to 176.
    expect(distributeDeltas([c, a, b], "x")).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 80, y: 0 },
    ]);
  });

  it("needs three boxes", () => {
    expect(distributeDeltas([a, b], "y")).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
  });
});

describe("scaleBox", () => {
  const box = { x: 0, y: 0, width: 192, height: 96 };

  it("moves the dragged edge to the grid", () => {
    expect(scaleBox(box, "e", { x: 401, y: 50 })).toEqual({ x: 0, y: 0, width: 400, height: 96 });
  });

  it("keeps proportions from a corner with Shift", () => {
    expect(scaleBox(box, "se", { x: 384, y: 120 }, true)).toEqual({
      x: 0,
      y: 0,
      width: 384,
      height: 192,
    });
    expect(scaleBox(box, "nw", { x: -192, y: 0 }, true)).toEqual({
      x: -192,
      y: -96,
      width: 384,
      height: 192,
    });
  });
});

describe("scaleNodes", () => {
  it("scales shapes and lines into the new box", () => {
    const nodes: CanvasNode[] = [
      { id: "r", type: "rect", x: 0, y: 0, width: 96, height: 64 },
      {
        id: "l",
        type: "line",
        x1: 96,
        y1: 32,
        x2: 192,
        y2: 32,
        points: [{ x: 144, y: 64 }],
      },
    ];
    const [r, l] = scaleNodes(
      nodes,
      { x: 0, y: 0, width: 192, height: 64 },
      { x: 0, y: 0, width: 384, height: 128 },
    );
    expect(r).toMatchObject({ x: 0, y: 0, width: 192, height: 128 });
    expect(l).toMatchObject({ x1: 192, y1: 64, x2: 384, y2: 64, points: [{ x: 288, y: 128 }] });
  });

  it("keeps shapes at least a grid step", () => {
    const [r] = scaleNodes(
      [{ id: "r", type: "rect", x: 0, y: 0, width: 32, height: 32 }],
      { x: 0, y: 0, width: 320, height: 32 },
      { x: 0, y: 0, width: 32, height: 32 },
    );
    expect(r).toMatchObject({ width: 16 });
  });
});

describe("countLabel", () => {
  it("declines the noun", () => {
    expect([1, 2, 5, 11, 12, 21, 22, 25].map(countLabel)).toEqual([
      "1 элемент",
      "2 элемента",
      "5 элементов",
      "11 элементов",
      "12 элементов",
      "21 элемент",
      "22 элемента",
      "25 элементов",
    ]);
  });
});
