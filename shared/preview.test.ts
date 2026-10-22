import { describe, expect, it } from "vitest";
import { PAGE_SCHEMA } from "./page-schema";
import { buildPagePreview, buildPreview, MAX_PREVIEW_SHAPES, PREVIEW_VERSION } from "./preview";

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

  it("shows a text as a faint bar of its words' colour, unbordered", () => {
    const preview = buildPreview([
      { type: "text", x: 0, y: 0, width: 100, height: 20, textColor: "ink" },
      { type: "text", x: 0, y: 40, width: 100, height: 20, textColor: "#ff0000" },
    ]);
    expect(preview?.shapes.map(({ k, fill, stroke }) => ({ k, fill, stroke }))).toEqual([
      { k: "r", fill: "#d8d7d6", stroke: null },
      { k: "r", fill: "#ffd1d1", stroke: null },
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

describe("buildPagePreview", () => {
  it("lists top-level frames with their content in frame coordinates", () => {
    const preview = buildPagePreview([
      { id: "f", type: "frame", x: 100, y: 100, width: 200, height: 100, text: "DEV\nnote" },
      { id: "a", type: "rect", x: 150, y: 125, width: 50, height: 50, parent: "f" },
      { id: "g", type: "frame", x: 120, y: 110, width: 40, height: 40, parent: "f" },
      { id: "b", type: "rect", x: 280, y: 180, width: 100, height: 100, parent: "g" },
      { id: "c", type: "rect", x: 900, y: 900, width: 10, height: 10 },
    ]);
    expect(preview.frames).toHaveLength(1);
    const [frame] = preview.frames ?? [];
    expect(frame).toMatchObject({ id: "f", name: "DEV", aspect: 2 });
    // a; the nested frame g; b cut at the frame's edge.
    expect(frame?.shapes.map(({ k, x, y, w, h }) => ({ k, x, y, w, h }))).toEqual([
      { k: "r", x: 0.25, y: 0.25, w: 0.25, h: 0.5 },
      { k: "f", x: 0.1, y: 0.1, w: 0.2, h: 0.4 },
      { k: "r", x: 0.9, y: 0.8, w: 0.1, h: 0.2 },
    ]);
    expect(preview.shapes.length).toBe(5);
  });

  // Containers hold blocks inside a sheet: what is in them (at any depth) is
  // the sheet's content, and they show as boxes in their colour.
  it("shows containers, what is in them and data models on their frame", () => {
    const container = (extra: Record<string, unknown>) => ({
      type: "container",
      container: { layout: "free", zone: "none", border: "solid", fill: true },
      ...extra,
    });
    const preview = buildPagePreview([
      { id: "f", type: "frame", x: 0, y: 0, width: 100, height: 100, text: "Схема" },
      container({ id: "c", x: 10, y: 10, width: 80, height: 80, parent: "f" }),
      container({
        id: "dmz",
        x: 20,
        y: 20,
        width: 60,
        height: 60,
        parent: "c",
        container: { zone: "dmz", border: "dashed", fill: false },
      }),
      { id: "a", type: "rect", x: 30, y: 30, width: 10, height: 10, parent: "dmz" },
      {
        id: "own",
        ...container({ x: 0, y: 0, width: 10, height: 10, parent: "f" }),
        container: { color: "#6fb08c", ownColor: true, border: "none", fill: true },
      },
      { id: "er", type: "datamodel", x: 50, y: 0, width: 50, height: 20, parent: "f" },
      // A container on the page belongs to no frame.
      container({ id: "loose", x: 500, y: 500, width: 10, height: 10 }),
      { id: "b", type: "rect", x: 501, y: 501, width: 5, height: 5, parent: "loose" },
    ]);
    expect(preview.frames).toHaveLength(1);
    expect(
      preview.frames?.[0]?.shapes.map(({ k, x, y, fill, stroke }) => ({ k, x, y, fill, stroke })),
    ).toEqual([
      // Blue by default, its tint over the paper.
      { k: "r", x: 0.1, y: 0.1, fill: "#f5f7fc", stroke: "#7fa0da" },
      // A zone's colour, no fill.
      { k: "r", x: 0.2, y: 0.2, fill: null, stroke: "#de8a84" },
      { k: "r", x: 0.3, y: 0.3, fill: null, stroke: "#28211d" },
      // Its own colour, no border.
      { k: "r", x: 0, y: 0, fill: "#f3f9f6", stroke: null },
      { k: "r", x: 0.5, y: 0, fill: "#ffffff", stroke: "#ddd8d5" },
    ]);
    // The whole page shows them all.
    expect(preview.shapes).toHaveLength(8);
  });

  it("keeps a frame's sheet format and orientation (for the export's rows)", () => {
    const sheet = { type: "frame", x: 0, y: 0, width: 1587, height: 1123 };
    const preview = buildPagePreview([
      { ...sheet, id: "a3", format: "a3", orientation: "landscape" },
      { ...sheet, id: "slide", x: 2000, format: "slide169" },
      { ...sheet, id: "own", x: 4000, format: "custom", orientation: "portrait" },
      { ...sheet, id: "odd", x: 6000, format: "b5", orientation: "sideways" },
    ]);
    expect(
      preview.frames?.map(({ id, format, orientation }) => ({ id, format, orientation })),
    ).toEqual([
      { id: "a3", format: "a3", orientation: "landscape" },
      { id: "slide", format: "slide169", orientation: undefined },
      { id: "own", format: undefined, orientation: undefined },
      { id: "odd", format: undefined, orientation: undefined },
    ]);
  });

  it("gives an empty preview for an empty page", () => {
    expect(buildPagePreview([])).toEqual({
      aspect: 1,
      shapes: [],
      frames: [],
      version: PREVIEW_VERSION,
    });
  });

  // Replicas that converted one page at once may list a node twice in its
  // z-order (shared/page-schema.ts): it counts once, where it comes first.
  it("counts a node listed twice once", () => {
    const frame = { id: "f", type: "frame", x: 0, y: 0, width: 100, height: 100 };
    const block = { id: "a", type: "rect", x: 10, y: 10, width: 20, height: 20, parent: "f" };
    expect(buildPagePreview([frame, block, { ...block, x: 50 }, frame])).toEqual(
      buildPagePreview([frame, block]),
    );
  });

  // Stored thumbnails older than this are computed again at start
  // (server/db/previews.ts): every page schema step raises it.
  it("is versioned with the page schema", () => {
    expect(buildPagePreview([]).version).toBe(PREVIEW_VERSION);
    expect(PREVIEW_VERSION).toBeGreaterThanOrEqual(PAGE_SCHEMA);
    // Format 3: frames carry their place.
    expect(PREVIEW_VERSION).toBe(PAGE_SCHEMA + 3);
  });
});
