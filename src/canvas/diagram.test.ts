import { describe, expect, it } from "vitest";
import {
  contentCorner,
  diagramChip,
  EDIT_FRAME_PAD,
  EDIT_TAG_GAP,
  EDIT_TAG_HEIGHT,
  EDIT_TAG_INSET,
  editFrame,
  editRevealBox,
  editTagPlace,
  escapeAction,
  fitDiagram,
  freeSpot,
  inEditFrame,
  isDiagramKind,
  pressAction,
  resizeDiagram,
  sameBox,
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

describe("the box", () => {
  it("maps canvas points into the layout (from the node's corner) and back by the inset", () => {
    const inset = { x: 64, y: 32 };
    expect(toLocal(inset, { x: 300, y: 250 })).toEqual({ x: 236, y: 218 });
    expect(toWorld(inset, { x: 236, y: 218 })).toEqual({ x: 300, y: 250 });
    const point = { x: 123, y: -45 };
    expect(toWorld(inset, toLocal(inset, point))).toEqual(point);
    expect(toWorldBox(inset, { x: 110, y: 60, width: 30, height: 20 })).toEqual({
      x: 174,
      y: 92,
      width: 30,
      height: 20,
    });
  });

  it("holds the content where it is and the room it was given", () => {
    const node = { x: 0, y: 0, room: { x: -64, y: -32, width: 800, height: 400 } };
    expect(contentCorner(node)).toEqual({ x: 64, y: 32 });
    expect(fitDiagram(node, { width: 300, height: 200 })).toEqual({
      x: 0,
      y: 0,
      width: 800,
      height: 400,
    });
    // Content that outgrows the room grows the box; the corner stays.
    expect(fitDiagram(node, { width: 1000, height: 200 })).toEqual({
      x: 0,
      y: 0,
      width: 1064,
      height: 400,
    });
    // Without room the box is the content's own.
    expect(fitDiagram({ x: 16, y: 16 }, { width: 300, height: 200 })).toEqual({
      x: 16,
      y: 16,
      width: 300,
      height: 200,
    });
    expect(
      sameBox({ x: 0, y: 0, width: 10, height: 10 }, { x: 0.5, y: 0, width: 10, height: 10 }),
    ).toBe(true);
  });

  const content = { x: 32, y: 32, width: 300, height: 200 };

  it("grows from a corner on the grid, the content staying where it is", () => {
    expect(resizeDiagram(content, content, "se", { x: 600, y: 410 })).toEqual({
      box: { x: 32, y: 32, width: 576, height: 384 },
      room: { x: 0, y: 0, width: 576, height: 384 },
    });
    // From the top-left: the box's corner moves, the content does not.
    expect(resizeDiagram(content, content, "nw", { x: -100, y: -20 })).toEqual({
      box: { x: -96, y: -16, width: 428, height: 248 },
      room: { x: -128, y: -48, width: 428, height: 248 },
    });
    // The other corners: one side each way.
    expect(resizeDiagram(content, content, "ne", { x: 512, y: 0 }).box).toEqual({
      x: 32,
      y: 0,
      width: 480,
      height: 232,
    });
    expect(resizeDiagram(content, content, "sw", { x: 0, y: 512 }).box).toEqual({
      x: 0,
      y: 32,
      width: 332,
      height: 480,
    });
  });

  it("stops at the content when pulled in; the content's own box keeps no room", () => {
    const grown = { x: 0, y: 0, width: 640, height: 480 };
    // Pulled far in from the bottom-right: back to the content's right and bottom.
    expect(resizeDiagram(grown, content, "se", { x: 100, y: 100 })).toEqual({
      box: { x: 0, y: 0, width: 332, height: 232 },
      room: { x: -32, y: -32, width: 332, height: 232 },
    });
    // Past the opposite corner it does not turn over.
    expect(resizeDiagram(grown, content, "nw", { x: 2000, y: 2000 }).box).toEqual({
      x: 32,
      y: 32,
      width: 608,
      height: 448,
    });
    expect(resizeDiagram(content, content, "se", { x: 0, y: 0 })).toEqual({
      box: content,
      room: null,
    });
  });

  it("snaps to the grid it is given (1: whole px with snapping off)", () => {
    expect(resizeDiagram(content, content, "se", { x: 401.4, y: 300.6 }, 1).box).toEqual({
      x: 32,
      y: 32,
      width: 369,
      height: 269,
    });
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
