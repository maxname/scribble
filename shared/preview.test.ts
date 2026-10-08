import { describe, expect, it } from "vitest";
import { buildPreview, MAX_PREVIEW_SHAPES } from "./preview";

const rect = (x: number, y: number, width: number, height: number, extra = {}) => ({
  type: "rect",
  x,
  y,
  width,
  height,
  ...extra,
});

describe("buildPreview", () => {
  it("is null without shapes", () => {
    expect(buildPreview([])).toBeNull();
    expect(buildPreview([{ type: "line", x1: 0, y1: 0, x2: 10, y2: 10 }])).toBeNull();
  });

  it("normalizes boxes to the union of the shapes", () => {
    const preview = buildPreview([rect(100, 100, 100, 50), rect(300, 150, 100, 100)]);
    expect(preview?.aspect).toBe(2);
    expect(preview?.shapes).toEqual([
      { k: "r", x: 0, y: 0, w: 0.333, h: 0.333, fill: null, stroke: "#28211d" },
      { k: "r", x: 0.667, y: 0.333, w: 0.333, h: 0.667, fill: null, stroke: "#28211d" },
    ]);
  });

  it("keeps print colours: fills only when filled, frames always white", () => {
    const preview = buildPreview([
      {
        type: "frame",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        fillColor: "paper",
        fillStyle: "solid",
      },
      rect(10, 10, 20, 20, { fillStyle: "solid", fillColor: "#E6EEFB", strokeColor: "#7fa0da" }),
      rect(50, 50, 20, 20, { fillStyle: "hatch", fillColor: "#e6eefb", strokeStyle: "none" }),
    ]);
    expect(preview?.shapes.map(({ k, fill, stroke }) => ({ k, fill, stroke }))).toEqual([
      { k: "f", fill: "#ffffff", stroke: "#28211d" },
      { k: "r", fill: "#e6eefb", stroke: "#7fa0da" },
      { k: "r", fill: null, stroke: null },
    ]);
  });

  it("skips malformed nodes and keeps the largest shapes when there are many", () => {
    const many = Array.from({ length: MAX_PREVIEW_SHAPES + 5 }, (_, i) => rect(i * 10, 0, 5, 5));
    const preview = buildPreview([
      rect(0, 0, 1000, 1000),
      { type: "rect", x: "a", y: 0, width: 1, height: 1 },
      rect(0, 0, 0, 10),
      ...many,
    ]);
    expect(preview?.shapes).toHaveLength(MAX_PREVIEW_SHAPES);
    expect(preview?.shapes[0]).toMatchObject({ x: 0, y: 0, w: 1, h: 1 });
  });
});
