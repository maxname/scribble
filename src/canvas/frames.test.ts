import { describe, expect, it } from "vitest";
import type { StyledLine, StyledShape } from "./connectors";
import {
  ancestors,
  DECOR_GAP,
  DECOR_INSET,
  descendants,
  drawOrder,
  dropGroup,
  formatFieldLabel,
  formatLabel,
  formatListSize,
  formatPatch,
  formatShort,
  frameAt,
  frameOrientation,
  frameTree,
  grownFrame,
  lineStampWidth,
  marginsHint,
  mmToPx,
  newFrameName,
  orientationPatch,
  outermost,
  parseOrientation,
  parsePrintMargins,
  parseSheetFormat,
  resizedFormat,
  sheetCaption,
  sheetDecorBoxes,
  sheetPartChip,
  sheetSize,
  toFront,
  visibleAt,
} from "./frames";
import { DEFAULT_STYLE } from "./style";

const node = (
  id: string,
  type: StyledShape["type"],
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<StyledShape> = {},
): StyledShape => ({ id, type, x, y, width, height, style: DEFAULT_STYLE, text: "", ...extra });
const line = (id: string, x1: number, y1: number, x2: number, y2: number): StyledLine => ({
  id,
  type: "line",
  x1,
  y1,
  x2,
  y2,
  style: DEFAULT_STYLE,
  text: "",
});

// Frame A (0..400) holds frame B (40..240) holding box b; box a is in A.
const A = node("A", "frame", 0, 0, 400, 400);
const B = node("B", "frame", 40, 40, 200, 200, { parent: "A" });
const a = node("a", "rect", 300, 300, 50, 50, { parent: "A" });
const b = node("b", "rect", 80, 80, 50, 50, { parent: "B" });
const outside = node("o", "rect", 600, 0, 50, 50);

describe("frameTree", () => {
  it("follows explicit parents and ignores missing, non-frame or cyclic ones", () => {
    const stray = node("s", "rect", 0, 0, 10, 10, { parent: "gone" });
    const inBox = node("x", "rect", 0, 0, 10, 10, { parent: "a" });
    const tree = frameTree([A, B, a, b, outside, stray, inBox]);
    expect(Object.fromEntries(tree.parent)).toEqual({ B: "A", a: "A", b: "B" });
    expect(tree.children.get("A")).toEqual(["B", "a"]);

    const p = node("P", "frame", 0, 0, 10, 10, { parent: "Q" });
    const q = node("Q", "frame", 0, 0, 10, 10, { parent: "P" });
    const cyclic = frameTree([p, q]);
    expect(cyclic.parent.size).toBe(1); // one link broken: no cycle
  });

  it("puts a line in the deepest frame holding both its ends, else on the page", () => {
    const inner = line("l1", 90, 90, 200, 200); // both ends in B
    const across = line("l2", 90, 90, 350, 350); // B and A: in A
    const out = line("l3", 90, 90, 620, 20); // A and the page: on the page
    const tree = frameTree([A, B, a, b, outside, inner, across, out]);
    expect(tree.parent.get("l1")).toBe("B");
    expect(tree.parent.get("l2")).toBe("A");
    expect(tree.parent.has("l3")).toBe(false);
  });
});

describe("drawing order and selections", () => {
  it("draws each frame's content right after it, siblings in z-order", () => {
    const nodes = [b, outside, A, a, B]; // z-order scrambled
    const tree = frameTree(nodes);
    expect(drawOrder(nodes, tree).map((n) => n.id)).toEqual(["o", "A", "a", "B", "b"]);
  });

  it("collects descendants and ancestors, and keeps only outermost ids", () => {
    const tree = frameTree([A, B, a, b]);
    expect([...descendants(tree, ["A"])].sort()).toEqual(["B", "a", "b"]);
    expect(ancestors(tree, "b")).toEqual(["B", "A"]);
    expect(outermost(tree, ["b", "A", "o"])).toEqual(["A", "o"]);
  });
});

describe("dropping into frames", () => {
  const nodes = [A, B, a, b, outside];
  const tree = frameTree(nodes);

  it("finds the innermost frame under the point", () => {
    expect(frameAt(nodes, tree, { x: 100, y: 100 })).toBe("B");
    expect(frameAt(nodes, tree, { x: 350, y: 20 })).toBe("A");
    expect(frameAt(nodes, tree, { x: 700, y: 700 })).toBeNull();
  });

  it("never drops a frame into itself or its own content", () => {
    expect(frameAt(nodes, tree, { x: 100, y: 100 }, new Set(["A"]))).toBeNull();
    expect(frameAt(nodes, tree, { x: 100, y: 100 }, new Set(["B"]))).toBe("A");
  });

  it("skips frames cut off by a clipping ancestor", () => {
    // C hangs out of B (which clips) beyond x = 240.
    const C = node("C", "frame", 200, 60, 120, 60, { parent: "B" });
    const all = [A, B, C];
    const clipped = frameTree(all);
    const byId = new Map(all.map((one) => [one.id, one]));
    expect(visibleAt(byId, clipped, "C", { x: 300, y: 80 })).toBe(false);
    expect(frameAt(all, clipped, { x: 300, y: 80 })).toBe("A");
    const open = [A, { ...B, clip: false }, C];
    expect(frameAt(open, frameTree(open), { x: 300, y: 80 })).toBe("C");
  });
});

describe("stacking after a drop", () => {
  it("brings the dropped shapes forward together with their lines, in order", () => {
    // Page: p (another shape), x and y with a line l between them on top, and
    // an unrelated line u. x and y are dropped into frame A.
    const p = node("p", "rect", 600, 0, 50, 50);
    const x = node("x", "rect", 600, 100, 50, 50);
    const y = node("y", "rect", 700, 100, 50, 50);
    const l: StyledLine = {
      ...line("l", 650, 125, 700, 125),
      startBinding: { nodeId: "x", side: null },
      endBinding: { nodeId: "y", side: null },
    };
    const u = line("u", 600, 300, 700, 300);
    const nodes = [A, x, l, p, y, u];
    const tree = frameTree(nodes);
    const group = dropGroup(nodes, tree, ["x", "y"], ["x", "y"]);
    expect([...group].sort()).toEqual(["l", "x", "y"]);
    // The line stays above both shapes (it was above x, and comes with them).
    expect(toFront(["A", "x", "y", "l", "p", "u"], group)).toEqual(["A", "p", "u", "x", "y", "l"]);
  });

  it("takes a dropped frame's content along", () => {
    const tree = frameTree([A, B, a, b]);
    expect([...dropGroup([A, B, a, b], tree, ["B"], ["B"])].sort()).toEqual(["B", "b"]);
  });
});

describe("newFrameName", () => {
  it("numbers new frames on from those there are", () => {
    expect(newFrameName(0)).toBe("Фрейм 1");
    expect(newFrameName(2)).toBe("Фрейм 3");
  });
});

describe("sheet formats", () => {
  it("sizes paper at 96 dpi, portrait first; slides are landscape by nature", () => {
    expect(sheetSize("a3", "landscape")).toEqual({ width: 1587, height: 1123 });
    expect(sheetSize("a3", "portrait")).toEqual({ width: 1123, height: 1587 });
    expect(sheetSize("a4", "portrait")).toEqual({ width: 794, height: 1123 });
    expect(sheetSize("a5", "portrait")).toEqual({ width: 559, height: 794 });
    expect(sheetSize("a2", "portrait")).toEqual({ width: 1587, height: 2245 });
    expect(sheetSize("a1", "portrait")).toEqual({ width: 2245, height: 3179 });
    expect(sheetSize("letter", "portrait")).toEqual({ width: 816, height: 1056 });
    expect(sheetSize("slide169", "landscape")).toEqual({ width: 1920, height: 1080 });
    expect(sheetSize("slide43", "landscape")).toEqual({ width: 1024, height: 768 });
    expect(sheetSize("slide169", "portrait")).toEqual({ width: 1080, height: 1920 });
    expect(sheetSize("custom", "landscape")).toBeNull();
  });

  it("reads formats and orientations, anything else as «Свой размер»", () => {
    expect(parseSheetFormat("a3")).toBe("a3");
    expect(parseSheetFormat("A3")).toBe("custom");
    expect(parseSheetFormat(undefined)).toBe("custom");
    expect(parseOrientation("portrait")).toBe("portrait");
    expect(parseOrientation("upright")).toBeNull();
  });

  it("stands a format as chosen (its natural way when none was kept), a custom one by its sides", () => {
    expect(
      frameOrientation({ width: 1587, height: 1123, format: "a3", orientation: "landscape" }),
    ).toBe("landscape");
    expect(frameOrientation({ width: 10, height: 10, format: "a4" })).toBe("portrait");
    expect(frameOrientation({ width: 10, height: 10, format: "slide43" })).toBe("landscape");
    expect(frameOrientation({ width: 640, height: 480 })).toBe("landscape");
    expect(frameOrientation({ width: 480, height: 640, orientation: "landscape" })).toBe(
      "portrait",
    );
  });

  it("resizes from the top-left corner: only the size is written, in the frame's orientation", () => {
    const frame = { x: 48, y: 96, width: 1600, height: 900 };
    expect(formatPatch(frame, "a3")).toEqual({
      format: "a3",
      orientation: "landscape",
      width: 1587,
      height: 1123,
    });
    expect(formatPatch({ ...frame, width: 400, height: 900 }, "a4")).toEqual({
      format: "a4",
      orientation: "portrait",
      width: 794,
      height: 1123,
    });
    // «Свой размер» keeps the size.
    expect(formatPatch({ ...frame, format: "a3", orientation: "landscape" }, "custom")).toEqual({
      format: "custom",
      orientation: "landscape",
    });
  });

  it("turns the sheet: a format's size the other way round, a custom one's sides swapped", () => {
    const a3 = {
      width: 1587,
      height: 1123,
      format: "a3" as const,
      orientation: "landscape" as const,
    };
    expect(orientationPatch(a3, "portrait")).toEqual({
      orientation: "portrait",
      width: 1123,
      height: 1587,
    });
    expect(orientationPatch({ width: 640, height: 480 }, "portrait")).toEqual({
      orientation: "portrait",
      width: 480,
      height: 640,
    });
    expect(orientationPatch({ width: 640, height: 480 }, "landscape")).toEqual({
      orientation: "landscape",
    });
  });

  it("becomes «Свой размер» when its edge is dragged, keeping its orientation", () => {
    expect(resizedFormat({ format: "a3" })).toEqual({ format: "custom" });
    expect(resizedFormat({ format: "custom" })).toEqual({});
    expect(resizedFormat({})).toEqual({});
  });

  it("names formats for the canvas, the panel and the export", () => {
    expect(formatLabel("a3", "landscape")).toBe("A3 · альбом");
    expect(formatLabel("custom", "portrait")).toBe("Свой размер");
    expect(formatFieldLabel("a3", "landscape")).toBe("A3 · 420 × 297");
    expect(formatFieldLabel("a3", "portrait")).toBe("A3 · 297 × 420");
    expect(formatFieldLabel("slide169", "landscape")).toBe("Слайд 16:9 · 1920 × 1080");
    expect(formatFieldLabel("custom", "landscape")).toBe("Свой размер");
    expect(formatListSize("letter")).toBe("216 × 279");
    expect(formatListSize("slide43")).toBe("1024 × 768");
    expect(formatShort("a1")).toBe("A1");
    expect(formatShort("custom")).toBe("Свой");
    expect(sheetCaption("a3", "landscape", 10)).toBe("A3 · альбом · поля 10 мм");
    expect(sheetCaption("custom", "landscape", null)).toBe("Свой размер");
  });

  it("keeps print margins between 5 and 25 mm", () => {
    expect(parsePrintMargins(10)).toBe(10);
    expect(parsePrintMargins(2)).toBe(5);
    expect(parsePrintMargins(40)).toBe(25);
    expect(parsePrintMargins("10")).toBeNull();
    expect(mmToPx(25.4)).toBeCloseTo(96);
  });
});

describe("the stamp and the legend on the sheet", () => {
  const a3 = { x: 0, y: 0, width: 1587, height: 1123 };
  const stamp = { corner: "right" as const, line: false, width: 400, height: 176 };
  const legend = { corner: "left" as const, width: 480, height: 112 };

  const { x: IN, y: FOOT } = DECOR_INSET;

  it("pins them to their bottom corners, equally far in, their feet on one line", () => {
    expect(sheetDecorBoxes(a3, 0, stamp, legend)).toEqual({
      stamp: { x: 1587 - IN - 400, y: 1123 - FOOT - 176, width: 400, height: 176 },
      legend: { x: IN, y: 1123 - FOOT - 112, width: 480, height: 112 },
    });
    const left = sheetDecorBoxes(a3, 0, { ...stamp, corner: "left" }, null);
    expect(left.stamp).toEqual({ x: IN, y: 1123 - FOOT - 176, width: 400, height: 176 });
    expect(left.legend).toBeNull();
  });

  it("keeps them inside the print margins", () => {
    const inset = mmToPx(10);
    const boxes = sheetDecorBoxes(a3, inset, stamp, legend);
    expect(boxes.stamp?.x).toBeCloseTo(1587 - inset - 400);
    expect(boxes.stamp?.y).toBeCloseTo(1123 - inset - 176);
    expect(boxes.legend?.x).toBeCloseTo(inset);
    expect(boxes.legend?.y).toBeCloseTo(1123 - inset - 112);
  });

  it("puts the legend above a stamp in its way, and a one-line stamp across the bottom", () => {
    const same = sheetDecorBoxes(a3, 0, stamp, { ...legend, corner: "right" });
    const stampTop = 1123 - FOOT - 176;
    expect(same.legend).toEqual({
      x: 1587 - IN - 480,
      y: stampTop - DECOR_GAP - 112,
      width: 480,
      height: 112,
    });
    const line = sheetDecorBoxes(a3, 0, { ...stamp, line: true, height: 30 }, legend);
    expect(line.stamp).toEqual({
      x: IN,
      y: 1123 - FOOT - 30,
      width: lineStampWidth(1587, 0),
      height: 30,
    });
    expect(lineStampWidth(1587, 0)).toBe(1587 - 2 * IN);
    expect(lineStampWidth(1587, 38)).toBe(1587 - 76);
    expect(line.legend?.y).toBe(1123 - FOOT - 30 - DECOR_GAP - 112);
  });

  it("follows the sheet when its format changes: still in its corners", () => {
    const turned = { x: 0, y: 0, ...sheetSize("a3", "portrait") } as typeof a3;
    const boxes = sheetDecorBoxes(turned, 0, stamp, legend);
    expect(boxes.stamp).toEqual({
      x: 1123 - IN - 400,
      y: 1587 - FOOT - 176,
      width: 400,
      height: 176,
    });
    expect(boxes.legend?.y).toBe(1587 - FOOT - 112);
    const a4 = { x: 0, y: 0, ...sheetSize("a4", "landscape") } as typeof a3;
    expect(sheetDecorBoxes(a4, 0, stamp, null).stamp).toEqual({
      x: 1123 - IN - 400,
      y: 794 - FOOT - 176,
      width: 400,
      height: 176,
    });
  });

  it("names a selected part on its chip, and the margins in the panel's hint", () => {
    expect(sheetPartChip("legend", {})).toBe("легенда · авто");
    expect(sheetPartChip("legend", { frozen: true })).toBe("легенда · вручную");
    expect(sheetPartChip("stamp", {})).toBe("штамп · полный");
    expect(sheetPartChip("stamp", { line: true })).toBe("штамп · строка");
    expect(marginsHint("a3", null)).toBe("A3 · 10 мм");
    expect(marginsHint("custom", 15)).toBe("Свой размер · 15 мм");
  });
});

describe("grownFrame", () => {
  const frame = { x: 0, y: 0, width: 400, height: 300 };

  it("grows a frame to keep a box 32 px clear of its right and bottom edges, on the grid", () => {
    expect(grownFrame(frame, { x: 300, y: 200, width: 150, height: 90 })).toEqual({
      width: 480,
      height: 320,
    });
    // Only the side that needs it; never smaller.
    expect(grownFrame(frame, { x: 32, y: 200, width: 100, height: 160 })).toEqual({
      width: 400,
      height: 400,
    });
  });

  it("leaves a frame that holds the box, and a sheet of a format", () => {
    expect(grownFrame(frame, { x: 32, y: 32, width: 100, height: 100 })).toBeNull();
    expect(
      grownFrame({ ...frame, format: "a4" }, { x: 300, y: 200, width: 400, height: 400 }),
    ).toBeNull();
  });
});
