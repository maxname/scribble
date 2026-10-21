import { describe, expect, it } from "vitest";
import {
  DIAGRAM_SCALE_MAX,
  DIAGRAM_SCALE_MIN,
  diagramChip,
  diagramScale,
  EDIT_FRAME_PAD,
  EDIT_TAG_GAP,
  EDIT_TAG_HEIGHT,
  EDIT_TAG_INSET,
  editFrame,
  editRevealBox,
  editTagPlace,
  escapeAction,
  freeSpot,
  inEditFrame,
  isDiagramKind,
  parseDiagramScale,
  pressAction,
  scaleDiagram,
  scaledSize,
  toLocal,
  toWorld,
  toWorldBox,
} from "./diagram";

describe("diagram kinds", () => {
  it("are sequences and mind maps", () => {
    expect(isDiagramKind("sequence")).toBe(true);
    expect(isDiagramKind("mindmap")).toBe(true);
    expect(isDiagramKind("table")).toBe(false);
    expect(isDiagramKind("frame")).toBe(false);
  });

  it("name the chip under a selected diagram by kind and size", () => {
    expect(diagramChip("sequence", { width: 523.4, height: 338 })).toBe(
      "Последовательность · 523 × 338",
    );
    expect(diagramChip("mindmap", { width: 96, height: 48.6 })).toBe("Карта мыслей · 96 × 49");
  });
});

describe("scale", () => {
  it("reads a stored scale within its bounds, else 1", () => {
    expect(parseDiagramScale(undefined)).toBe(1);
    expect(parseDiagramScale("2")).toBe(1);
    expect(parseDiagramScale(0)).toBe(1);
    expect(parseDiagramScale(-2)).toBe(1);
    expect(parseDiagramScale(Number.NaN)).toBe(1);
    expect(parseDiagramScale(1.5)).toBe(1.5);
    expect(parseDiagramScale(0.1)).toBe(DIAGRAM_SCALE_MIN);
    expect(parseDiagramScale(10)).toBe(DIAGRAM_SCALE_MAX);
    expect(diagramScale({})).toBe(1);
    expect(diagramScale({ scale: 2 })).toBe(2);
  });

  it("maps canvas points into the layout's own units about the corner, and back", () => {
    const corner = { x: 100, y: 50 };
    expect(toLocal(corner, 2, { x: 300, y: 250 })).toEqual({ x: 200, y: 150 });
    expect(toWorld(corner, 2, { x: 200, y: 150 })).toEqual({ x: 300, y: 250 });
    // The corner stays put.
    expect(toLocal(corner, 0.5, corner)).toEqual(corner);
    const point = { x: 123, y: -45 };
    expect(toWorld(corner, 0.75, toLocal(corner, 0.75, point))).toEqual(point);
    expect(toWorldBox(corner, 2, { x: 110, y: 60, width: 30, height: 20 })).toEqual({
      x: 120,
      y: 70,
      width: 60,
      height: 40,
    });
    expect(scaledSize({ width: 300, height: 120 }, 1.5)).toEqual({ width: 450, height: 180 });
  });

  it("scales from a corner, the opposite one staying, proportions kept", () => {
    const box = { x: 0, y: 0, width: 400, height: 200 };
    expect(scaleDiagram(box, 1, "se", { x: 800, y: 400 })).toEqual({
      x: 0,
      y: 0,
      width: 800,
      height: 400,
      scale: 2,
    });
    const square = { x: 0, y: 0, width: 400, height: 192 };
    expect(scaleDiagram(square, 1, "nw", { x: -400, y: -192 })).toEqual({
      x: -400,
      y: -192,
      width: 800,
      height: 384,
      scale: 2,
    });
    // The box's corner lands on the grid: a bottom edge off it may move by
    // less than half a step.
    expect(scaleDiagram(box, 1, "nw", { x: -400, y: -200 })).toMatchObject({
      x: -400,
      y: -192,
      width: 800,
      height: 400,
    });
    // Towards the corner: smaller (the pointer on the grid: 208, 96).
    expect(scaleDiagram(box, 1, "ne", { x: 200, y: 100 })).toEqual({
      x: 0,
      y: 96,
      width: 208,
      height: 104,
      scale: 0.52,
    });
  });

  it("follows the side the pointer moved more, its edge on the grid", () => {
    const box = { x: 0, y: 0, width: 400, height: 200 };
    const scaled = scaleDiagram(box, 1, "se", { x: 500, y: 100 });
    // 500 across leads (×1.25), landing on the grid at 496.
    expect(scaled.width).toBe(496);
    expect(scaled.scale).toBeCloseTo(1.24);
    expect(scaled.height).toBeCloseTo(248);
  });

  it("scales a scaled diagram from its own size", () => {
    // Laid out 400 × 200, shown at 2.
    const box = { x: 32, y: 32, width: 800, height: 400 };
    const scaled = scaleDiagram(box, 2, "se", { x: 32 + 400, y: 224 });
    expect(scaled).toEqual({ x: 32, y: 32, width: 400, height: 200, scale: 1 });
  });

  it("keeps within its bounds", () => {
    const box = { x: 0, y: 0, width: 400, height: 200 };
    expect(scaleDiagram(box, 1, "se", { x: 10_000, y: 10_000 }).scale).toBe(DIAGRAM_SCALE_MAX);
    const small = scaleDiagram(box, 1, "se", { x: 16, y: 16 });
    expect(small.scale).toBe(DIAGRAM_SCALE_MIN);
    expect(small.width).toBe(100);
    // Past the opposite corner it does not turn over.
    expect(scaleDiagram(box, 1, "se", { x: -500, y: -500 }).scale).toBe(DIAGRAM_SCALE_MIN);
  });
});

describe("edit mode", () => {
  it("draws its dashed frame round the diagram, the tag on its top edge", () => {
    const { frame, tag } = editFrame({ x: 100, y: 80, width: 300, height: 200 });
    expect(frame).toEqual({
      x: 100 - EDIT_FRAME_PAD,
      y: 80 - EDIT_FRAME_PAD,
      width: 300 + 2 * EDIT_FRAME_PAD,
      height: 200 + 2 * EDIT_FRAME_PAD,
    });
    expect(tag.y + EDIT_TAG_HEIGHT / 2).toBe(frame.y);
    expect(tag.x).toBeGreaterThan(frame.x);
  });

  it("moves the tag off a frame's name it would cover", () => {
    const frame = { x: 90, y: 70, width: 400, height: 220 };
    const free = editTagPlace(frame, 120, [{ x: 0, y: 0, width: 40, height: 12 }]);
    expect(free).toEqual({ x: frame.x + EDIT_TAG_INSET, y: frame.y - EDIT_TAG_HEIGHT / 2 });
    // The frame's name sits on the tag's place: past its end, on the edge.
    const name = { x: 95, y: 55, width: 90, height: 15 };
    const moved = editTagPlace(frame, 120, [name]);
    expect(moved).toEqual({ x: 185 + EDIT_TAG_GAP, y: frame.y - EDIT_TAG_HEIGHT / 2 });
    // No room along the edge: under the name instead.
    const long = { x: 95, y: 55, width: 330, height: 15 };
    const under = editTagPlace(frame, 120, [long]);
    expect(under.x).toBe(frame.x + EDIT_TAG_INSET);
    expect(under.y).toBeGreaterThanOrEqual(long.y + long.height);
  });

  it("keeps a press within the frame inside the diagram", () => {
    const screen = { x: 100, y: 80, width: 300, height: 200 };
    expect(inEditFrame(screen, { x: 250, y: 180 })).toBe(true);
    expect(inEditFrame(screen, { x: 100 - EDIT_FRAME_PAD, y: 80 })).toBe(true);
    expect(inEditFrame(screen, { x: 100 - EDIT_FRAME_PAD - 1, y: 80 })).toBe(false);
    expect(inEditFrame(screen, { x: 250, y: 300 })).toBe(false);
  });

  it("takes Esc back step by step: what is picked, then the diagram", () => {
    expect(escapeAction(true, true)).toBe("unpick");
    expect(escapeAction(true, false)).toBe("exit");
    expect(escapeAction(false, false)).toBe("canvas");
    expect(escapeAction(false, true)).toBe("canvas");
  });

  it("leaves the diagram on a press outside it, else picks or drops", () => {
    expect(pressAction(false, false)).toBe("exit");
    expect(pressAction(false, true)).toBe("exit");
    expect(pressAction(true, true)).toBe("pick");
    expect(pressAction(true, false)).toBe("unpick");
  });

  it("brings the diagram into view on entering with its frame and tag", () => {
    const box = { x: 100, y: 80, width: 300, height: 200 };
    const pad = EDIT_FRAME_PAD + EDIT_TAG_HEIGHT;
    expect(editRevealBox(box, 1)).toEqual({
      x: 100 - pad,
      y: 80 - pad,
      width: 300 + 2 * pad,
      height: 200 + 2 * pad,
    });
    // The frame and tag keep their screen size: more world round it zoomed out.
    expect(editRevealBox(box, 0.5).x).toBe(100 - 2 * pad);
  });
});

describe("freeSpot", () => {
  const size = { width: 160, height: 96 };

  it("takes the start when nothing is in the way", () => {
    expect(freeSpot(size, [], { x: 64, y: 64 }, null)).toEqual({ x: 64, y: 64 });
    // On the grid.
    expect(freeSpot(size, [], { x: 70, y: 57 }, null)).toEqual({ x: 64, y: 64 });
  });

  it("keeps clear of what is there, nearest the start", () => {
    const block = { x: 0, y: 0, width: 160, height: 96 };
    const at = freeSpot(size, [block], { x: 0, y: 0 }, null);
    const clear =
      at.x >= block.x + block.width + 32 ||
      at.x + size.width + 32 <= block.x ||
      at.y >= block.y + block.height + 32 ||
      at.y + size.height + 32 <= block.y;
    expect(clear).toBe(true);
    expect(Math.hypot(at.x, at.y)).toBeLessThan(400);
  });

  it("stays within its area (a frame)", () => {
    const area = { x: 32, y: 48, width: 960, height: 560 };
    const blocks = [{ x: 32, y: 48, width: 400, height: 200 }];
    const at = freeSpot(size, blocks, { x: area.x, y: area.y }, area);
    expect(at.x).toBeGreaterThanOrEqual(area.x);
    expect(at.y).toBeGreaterThanOrEqual(area.y);
    expect(at.x + size.width).toBeLessThanOrEqual(area.x + area.width);
    expect(at.y + size.height).toBeLessThanOrEqual(area.y + area.height);
  });

  it("goes right of everything when its area has no room", () => {
    const area = { x: 0, y: 0, width: 200, height: 120 };
    const full = [{ x: 0, y: 0, width: 200, height: 120 }];
    expect(freeSpot(size, full, { x: 0, y: 0 }, area)).toEqual({ x: 240, y: 0 });
  });
});
