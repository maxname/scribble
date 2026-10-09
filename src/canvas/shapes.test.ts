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
} from "./shapes";

const box = { x: 0, y: 0, width: 160, height: 112 };

describe("library", () => {
  it("knows every kind, sized on the grid", () => {
    for (const kind of SHAPE_KINDS) {
      const info = shapeInfo(kind);
      expect(info.name).toBeTruthy();
      expect(info.size.every((v) => v % 16 === 0)).toBe(true);
      expect(shapeDrawing(kind, box).parts.length).toBeGreaterThan(0);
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
    const area = shapeTextArea("database", tall);
    expect(area.y).toBeLessThanOrEqual(28);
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

  it("puts the label under people and devices, inside the others", () => {
    expect(shapeTextArea("user", box).y).toBeGreaterThan(box.height);
    const decision = shapeTextArea("decision", box);
    expect(decision).toEqual({ x: 40, y: 28, width: 80, height: 56 });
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
