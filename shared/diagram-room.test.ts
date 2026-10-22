import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  diagramBox,
  diagramInset,
  diagramScaleIntoRoom,
  parseDiagramRoom,
} from "./diagram-room.ts";
import { migrateNodes, pageDoc, pageNodes } from "./page-doc.ts";
import { migratePage, PAGE_MIGRATIONS, PAGE_SCHEMA, pageSchema } from "./page-schema.ts";
import type { RawNode } from "./preview.ts";

const STEP = PAGE_MIGRATIONS.find((step) => step.run === diagramScaleIntoRoom);
const BEFORE = (STEP?.to ?? PAGE_SCHEMA) - 1;

const diagram = (type: string, extra: Record<string, unknown> = {}): RawNode => ({
  id: type,
  type,
  x: 32,
  y: 64,
  width: 600,
  height: 400,
  ...extra,
});

describe("a diagram's room", () => {
  it("reads only a finite box of positive size", () => {
    expect(parseDiagramRoom({ x: -32, y: 0, width: 640, height: 480 })).toEqual({
      x: -32,
      y: 0,
      width: 640,
      height: 480,
    });
    expect(parseDiagramRoom(null)).toBeNull();
    expect(parseDiagramRoom([1, 2, 3, 4])).toBeNull();
    expect(parseDiagramRoom({ x: 0, y: 0, width: 0, height: 10 })).toBeNull();
    expect(parseDiagramRoom({ x: 0, y: "0", width: 10, height: 10 })).toBeNull();
    expect(parseDiagramRoom({ x: Number.NaN, y: 0, width: 10, height: 10 })).toBeNull();
  });

  it("is the union of the content and the room; the content sits in by the room's reach", () => {
    const corner = { x: 100, y: 100 };
    const size = { width: 300, height: 200 };
    expect(diagramBox(corner, size)).toEqual({ x: 100, y: 100, width: 300, height: 200 });
    // Room to the right and below.
    expect(diagramBox(corner, size, { x: 0, y: 0, width: 400, height: 240 })).toEqual({
      x: 100,
      y: 100,
      width: 400,
      height: 240,
    });
    // Room to the left and above; a content bigger than it still fits.
    const room = { x: -64, y: -32, width: 200, height: 100 };
    expect(diagramBox(corner, size, room)).toEqual({ x: 36, y: 68, width: 364, height: 232 });
    expect(diagramInset({ room })).toEqual({ x: 64, y: 32 });
    expect(diagramInset({})).toEqual({ x: 0, y: 0 });
    expect(diagramInset({ room: { x: 16, y: 16, width: 10, height: 10 } })).toEqual({ x: 0, y: 0 });
  });
});

describe("schema step: diagrams keep their natural size in a box of their own", () => {
  it("is registered after the step before it", () => {
    expect(STEP).toBeDefined();
    expect(STEP?.to).toBe(9);
  });

  it("brings a bigger diagram's content back to 1×, the old box kept as its room", () => {
    const [node] = migrateNodes([diagram("sequence", { scale: 2 })], BEFORE);
    expect(node).toEqual({
      ...diagram("sequence"),
      room: { x: 0, y: 0, width: 600, height: 400 },
    });
  });

  it("brings a smaller one back to its content's size, at the same corner", () => {
    const [node] = migrateNodes([diagram("mindmap", { scale: 0.5 })], BEFORE);
    expect(node).toEqual({ ...diagram("mindmap"), width: 1200, height: 800 });
  });

  it("grows its frame to keep the content, unless the frame is a sheet of a format", () => {
    const frame = (extra: Record<string, unknown> = {}): RawNode => ({
      id: "f",
      type: "frame",
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      ...extra,
    });
    const scaled = diagram("sequence", { scale: 0.5, parent: "f" });
    const nodes = migrateNodes([frame(), scaled], BEFORE);
    // 32 + 1200 + 32 → 1264, 64 + 800 + 32 → 896, on the grid.
    expect(nodes[0]).toEqual(frame({ width: 1264, height: 896 }));
    const sheet = migrateNodes([frame({ format: "a4" }), scaled], BEFORE);
    expect(sheet[0]).toEqual(frame({ format: "a4" }));
  });

  it("reads the old scale as that version did: within 0.25–4, nonsense as 1", () => {
    const nodes = migrateNodes(
      [
        diagram("datamodel", { scale: 10 }),
        { ...diagram("sequence", { scale: "2" }), id: "odd" },
        { ...diagram("mindmap", { scale: 0.1 }), id: "tiny" },
      ],
      BEFORE,
    );
    expect(nodes[0]).toMatchObject({ width: 600, height: 400, room: { width: 600 } });
    expect(nodes[0]).not.toHaveProperty("scale");
    expect(nodes[1]).toEqual({ ...diagram("sequence"), id: "odd" });
    expect(nodes[2]).toMatchObject({ width: 2400, height: 1600 });
  });

  it("leaves other nodes and unscaled diagrams alone", () => {
    const nodes = [
      diagram("sequence"),
      { ...diagram("rect", { scale: 2 }), id: "r" },
      { ...diagram("mindmap", { room: { x: 0, y: 0, width: 700, height: 500 } }), id: "m" },
    ];
    expect(migrateNodes(nodes, BEFORE)).toEqual(nodes);
  });

  it("finds nothing to do a second time", () => {
    const doc = pageDoc([diagram("sequence", { scale: 1.5 })], BEFORE);
    expect(migratePage(doc)).toBe(true);
    const once = pageNodes(doc);
    const again = pageDoc(once, BEFORE);
    migratePage(again);
    expect(pageNodes(again)).toEqual(once);
    expect(migratePage(doc)).toBe(false);
  });

  it("gives the same page on two replicas converting at once", () => {
    const stored = pageDoc(
      [diagram("sequence", { scale: 2 }), { ...diagram("mindmap", { scale: 0.5 }), id: "m" }],
      BEFORE,
    );
    const replica = () => {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(stored));
      return doc;
    };
    const [a, b] = [replica(), replica()];
    migratePage(a);
    migratePage(b);
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    for (const doc of [a, b]) expect(pageSchema(doc)).toBe(PAGE_SCHEMA);
    expect(pageNodes(a)).toEqual(pageNodes(b));
    expect(pageNodes(a).map((node) => node.scale)).toEqual([undefined, undefined]);
  });
});
