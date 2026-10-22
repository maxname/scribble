import { describe, expect, it } from "vitest";
import type { ShapeNode } from "./geometry";
import {
  blockOrigin,
  ellipsize,
  ICON_GAP,
  iconBoxes,
  labelBox,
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

describe("icons in shapes", () => {
  // Text area 8..192 × 8..112 (padding 8).
  const rect: ShapeNode = { id: "r", type: "rect", x: 0, y: 0, width: 200, height: 120 };

  it("puts the row in the chosen corner, running inwards", () => {
    const right = iconBoxes(rect, 3, 24, "bottom-right");
    expect(right.map((b) => [b.x, b.y])).toEqual([
      [168, 88],
      [168 - 24 - ICON_GAP, 88],
      [168 - 2 * (24 + ICON_GAP), 88],
    ]);
    const topLeft = iconBoxes(rect, 2, 16, "top-left");
    expect(topLeft.map((b) => [b.x, b.y])).toEqual([
      [8, 8],
      [8 + 16 + ICON_GAP, 8],
    ]);
  });

  it("leaves out icons that do not fit", () => {
    // 184 wide: (184 + 4) / (32 + 4) = 5 icons of 32.
    expect(iconBoxes(rect, 12, 32, "bottom-left")).toHaveLength(5);
  });

  it("draws icons smaller in a block too low for them, not at all below the minimum", () => {
    const flat: ShapeNode = { ...rect, height: 30 }; // text area ~15 high
    const boxes = iconBoxes(flat, 2, 24, "bottom-right");
    expect(boxes).toHaveLength(2);
    for (const box of boxes) {
      expect(box.width).toBe(15);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(30);
    }
    expect((boxes[0]?.x ?? 0) - (boxes[1]?.x ?? 0)).toBe(15 + ICON_GAP);
    const thin: ShapeNode = { ...rect, height: 18 }; // text area under 10 high
    expect(iconBoxes(thin, 2, 24, "bottom-right")).toEqual([]);
  });

  it("centres a run on the middle of a side and stacks columns", () => {
    // Bottom middle: 2 × 24 + gap = 52 wide, centred in 8..192.
    expect(iconBoxes(rect, 2, 24, "bottom").map((b) => [b.x, b.y])).toEqual([
      [74, 88],
      [102, 88],
    ]);
    // A column from the top right, running down.
    expect(iconBoxes(rect, 2, 24, "top-right", "column").map((b) => [b.x, b.y])).toEqual([
      [168, 8],
      [168, 36],
    ]);
    // A column from the bottom left, running up; 104 high: 3 of 32 fit.
    expect(iconBoxes(rect, 12, 32, "bottom-left", "column")).toHaveLength(3);
    expect(iconBoxes(rect, 1, 32, "bottom-left", "column")[0]).toMatchObject({ x: 8, y: 80 });
    // Centre: centred both ways.
    expect(iconBoxes(rect, 1, 24, "center")[0]).toMatchObject({ x: 88, y: 48 });
  });

  it("moves the label off a column's edge or beside a side's row, not off centred icons", () => {
    expect(labelBox(rect, 2, 24, "top-left", "column")).toEqual({
      x: 36,
      y: 8,
      width: 156,
      height: 104,
    });
    expect(labelBox(rect, 2, 24, "center")).toEqual({ x: 8, y: 8, width: 184, height: 104 });
    // A row from the middle of the left side: the label sits to its right.
    expect(labelBox(rect, 2, 24, "left")).toEqual({ x: 64, y: 8, width: 128, height: 104 });
    expect(labelBox(rect, 1, 24, "top", "column")).toEqual({ x: 8, y: 36, width: 184, height: 76 });
  });

  it("moves the label off the icon row's edge", () => {
    expect(labelBox(rect, 0, 24, "bottom-right")).toEqual({ x: 8, y: 8, width: 184, height: 104 });
    expect(labelBox(rect, 2, 24, "bottom-right")).toEqual({ x: 8, y: 8, width: 184, height: 76 });
    expect(labelBox(rect, 2, 24, "top-left")).toEqual({ x: 8, y: 36, width: 184, height: 76 });
  });
});

describe("ellipsize", () => {
  // One unit per character.
  const measure = (s: string) => s.length;

  it("keeps text that fits", () => {
    expect(ellipsize("Платежи", 7, measure)).toBe("Платежи");
  });

  it("cuts with an ellipsis, without a space before it", () => {
    expect(ellipsize("Платёжный шлюз", 8, measure)).toBe("Платёжн…");
    expect(ellipsize("Платёжный шлюз", 11, measure)).toBe("Платёжный…");
  });

  it("gives nothing when not even a letter fits", () => {
    expect(ellipsize("Шлюз", 1, measure)).toBe("");
    expect(ellipsize("Шлюз", 2, measure)).toBe("Ш…");
  });
});
