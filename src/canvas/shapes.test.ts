import { describe, expect, it } from "vitest";
import {
  drawingBox,
  iconFitsShape,
  SHAPE_KINDS,
  SHAPES,
  searchShapes,
  shapeDrawing,
  shapeInfo,
  shapeSilhouette,
  shapeTextArea,
  shapeTones,
} from "./shapes";

const box = { x: 0, y: 0, width: 160, height: 112 };

describe("library", () => {
  it("knows every kind, sized on the grid", () => {
    for (const kind of SHAPE_KINDS) {
      const info = shapeInfo(kind);
      expect(info.name).toBeTruthy();
      expect(info.size.every((v) => v % 16 === 0)).toBe(true);
      expect(shapeDrawing(kind, box).marks.some((mark) => mark.body)).toBe(true);
    }
    expect(SHAPES.filter((s) => s.category === "basic").map((s) => s.id)).toEqual([
      "rect",
      "ellipse",
      "triangle",
    ]);
  });
});

describe("geometry", () => {
  it("keeps a cylinder's cap modest and its contour on the cap and the bottom", () => {
    const tall = { x: 0, y: 0, width: 160, height: 400 };
    const outline = shapeSilhouette("database", tall);
    const ys = outline.map((p) => p.y);
    expect(Math.min(...ys)).toBeCloseTo(0, 0);
    expect(Math.max(...ys)).toBeCloseTo(400, 0);
    // The cap is 14px high at most (twice its radius).
    const cap = shapeDrawing("database", tall).marks.at(-1)?.paths[0]?.points ?? [];
    expect(Math.max(...cap.map((p) => p.y))).toBeLessThanOrEqual(28);
  });

  it("draws a server as a box in depth, its contour on the visible faces", () => {
    const outline = shapeSilhouette("server", { x: 0, y: 0, width: 96, height: 64 });
    expect(outline.some((p) => p.x === 0 && p.y === 0)).toBe(false);
    expect(outline.some((p) => p.x === 96 && p.y === 0)).toBe(true);
    // The front's bottom-left corner (rounded by 2px).
    expect(outline.some((p) => Math.hypot(p.x, p.y - 64) < 2)).toBe(true);
  });

  it("gives a longer queue more slots", () => {
    const slots = (width: number) =>
      shapeDrawing("queue", { x: 0, y: 0, width, height: 48 }).marks.filter(
        (mark) => mark.fill === "top" || mark.fill === "border",
      ).length;
    expect(slots(128)).toBe(4);
    expect(slots(320)).toBeGreaterThan(8);
  });

  it("fits pictograms into the box with their proportions, centred", () => {
    const wide = { x: 0, y: 0, width: 300, height: 80 };
    const drawn = drawingBox("user", wide);
    expect(drawn.height).toBeCloseTo(80);
    expect(drawn.width).toBeLessThan(80);
    expect(drawn.x + drawn.width / 2).toBeCloseTo(150);
    // Blocks stretch with the box.
    expect(drawingBox("decision", wide)).toEqual(wide);
  });

  it("puts the label under pictures, inside flowchart shapes", () => {
    expect(shapeTextArea("user", box).y).toBeGreaterThan(box.height);
    expect(shapeTextArea("database", box).y).toBeGreaterThan(box.height);
    const decision = shapeTextArea("decision", box);
    expect(decision).toEqual({ x: 40, y: 28, width: 80, height: 56 });
  });
});

describe("shapeTones", () => {
  it("makes the top face lighter and the side darker, as on the sheet", () => {
    const tones = shapeTones(0xe6eefb, 0x7fa0da);
    expect(tones.top.toString(16)).toBe("f5f8fd");
    expect(tones.side.toString(16)).toBe("c5d5f0");
  });
});

describe("searchShapes", () => {
  it("finds by the first letters of the words, then by aliases", () => {
    const found = searchShapes("бд");
    expect(found.slice(0, 3).map((m) => m.shape.name)).toEqual(["База данных", "Кэш", "Хранилище"]);
    expect(found[0]?.marks).toEqual([
      [0, 1],
      [5, 6],
    ]);
    expect(searchShapes("kafka")[0]?.shape.id).toBe("queue");
    expect(searchShapes("Реш")[0]?.marks).toEqual([[0, 3]]);
  });

  it("pairs library images with shapes by name", () => {
    expect(iconFitsShape("PostgreSQL", shapeInfo("database"))).toBe(true);
    expect(iconFitsShape("Redis logo", shapeInfo("cache"))).toBe(true);
    expect(iconFitsShape("Keycloak", shapeInfo("database"))).toBe(false);
  });
});

describe("flowchart forms", () => {
  it("are flat: one gradient outline, no highlights, no ground shadow (the design's 3.6)", () => {
    for (const kind of ["process", "decision", "document", "terminator", "manual-input"] as const) {
      const drawing = shapeDrawing(kind, box);
      expect(drawing.marks).toHaveLength(1);
      expect(drawing.marks[0]).toMatchObject({ fill: "fill", gradient: true, body: true });
      expect(drawing.shadow.rx).toBe(0);
    }
    // Library pictures keep theirs.
    expect(shapeDrawing("database", box).shadow.rx).toBeGreaterThan(0);
  });
});
