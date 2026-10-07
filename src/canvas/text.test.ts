import { describe, expect, it } from "vitest";
import type { ShapeNode } from "./geometry";
import {
  blockOrigin,
  lineLabelBox,
  pathMidpoint,
  pointAlongPath,
  projectOnPath,
  TEXT_PADDING,
  textBox,
  textResolution,
  underlineSegments,
} from "./text";

const shape = (type: ShapeNode["type"]): ShapeNode => ({
  id: "s",
  type,
  x: 0,
  y: 0,
  width: 200,
  height: 100,
});

describe("textBox", () => {
  it("pads the rectangle", () => {
    expect(textBox(shape("rect"))).toEqual({
      x: TEXT_PADDING,
      y: TEXT_PADDING,
      width: 200 - 2 * TEXT_PADDING,
      height: 100 - 2 * TEXT_PADDING,
    });
  });

  it("stays inside ellipses and in the wide part of triangles", () => {
    const ellipse = textBox(shape("ellipse"));
    expect(ellipse.width).toBeLessThan(200 * Math.SQRT1_2);
    expect(ellipse.x).toBeGreaterThan(0);
    const triangle = textBox(shape("triangle"));
    expect(triangle.y).toBeGreaterThanOrEqual(50);
    expect(triangle.x).toBeGreaterThanOrEqual(50);
  });

  it("shrinks the padding for tiny shapes", () => {
    const box = textBox({ ...shape("rect"), width: 16, height: 16 });
    expect(box.width).toBeGreaterThan(0);
    expect(box.x).toBe(4);
  });
});

describe("blockOrigin", () => {
  const box = { x: 0, y: 0, width: 100, height: 60 };

  it("places the block by horizontal and vertical alignment", () => {
    expect(blockOrigin(box, 40, 20, "center", "middle")).toEqual({ x: 30, y: 20 });
    expect(blockOrigin(box, 40, 20, "left", "top")).toEqual({ x: 0, y: 0 });
    expect(blockOrigin(box, 40, 20, "right", "bottom")).toEqual({ x: 60, y: 40 });
  });

  it("lets tall text overflow around the middle", () => {
    expect(blockOrigin(box, 40, 100, "center", "middle").y).toBe(-20);
  });
});

describe("underlineSegments", () => {
  it("underlines each line under its own extent", () => {
    const segments = underlineSegments({ x: 10, y: 0 }, [80, 40, 0], 16, "center");
    expect(segments).toHaveLength(2);
    expect(segments[0]?.[0].x).toBe(10);
    expect(segments[1]?.[0].x).toBe(30);
    expect(segments[1]?.[1].x).toBe(70);
    expect(segments[1]?.[0].y).toBeGreaterThan(segments[0]?.[0].y ?? 0);
  });
});

describe("textResolution", () => {
  it("steps by powers of two and never drops below 1", () => {
    expect(textResolution(0.3, 1)).toBe(1);
    expect(textResolution(1, 2)).toBe(2);
    expect(textResolution(1.5, 2)).toBe(4);
    expect(textResolution(100, 2)).toBe(16);
  });
});

describe("line labels", () => {
  it("centres on the middle of the path by length", () => {
    const elbow = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 300 },
    ];
    expect(pathMidpoint(elbow)).toEqual({ x: 100, y: 100 });
    const box = lineLabelBox(elbow);
    expect(blockOrigin(box, 40, 20, "center", "middle")).toEqual({ x: 80, y: 90 });
  });
});

describe("dragging line labels", () => {
  const path = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];

  it("finds points along the path with the segment's normal", () => {
    expect(pointAlongPath(path, 0.25)).toEqual({ point: { x: 50, y: 0 }, normal: { x: -0, y: 1 } });
    expect(pointAlongPath(path, 0.75).point).toEqual({ x: 100, y: 50 });
  });

  it("projects a pointer to a position along the path and a side offset", () => {
    expect(projectOnPath(path, { x: 50, y: 20 })).toEqual({ t: 0.25, offset: 20 });
    const beside = projectOnPath(path, { x: 130, y: 50 });
    expect(beside.t).toBeCloseTo(0.75);
    expect(beside.offset).toBe(-30);
  });

  it("places the label box at the dragged position", () => {
    const box = lineLabelBox(path, 0.25, 20);
    expect(box.x + box.width / 2).toBe(50);
    expect(box.y).toBe(20);
  });
});
