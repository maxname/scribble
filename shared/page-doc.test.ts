import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { migrateNodes, pageDoc, pageNodes } from "./page-doc.ts";
import { PAGE_SCHEMA, pageSchema } from "./page-schema.ts";

const frame = { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "PROD" };
const block = { id: "a", type: "rect", x: 16, y: 16, width: 96, height: 48, parent: "f" };

describe("pageDoc and pageNodes", () => {
  it("round-trip nodes in their z-order, the schema recorded", () => {
    const doc = pageDoc([frame, block], 0);
    expect(pageNodes(doc)).toEqual([frame, block]);
    expect(pageSchema(doc)).toBe(0);
    expect(pageSchema(pageDoc([]))).toBe(PAGE_SCHEMA);
  });

  it("list a node the z-order holds twice once, where it comes first; strays last", () => {
    const doc = pageDoc([frame, block]);
    doc.getArray<string>("order").insert(0, ["a"]);
    doc.getArray<string>("order").push(["gone", "f"]);
    const stray = new Y.Map<unknown>(Object.entries({ type: "rect", x: 0, y: 0 }));
    doc.getMap<Y.Map<unknown>>("nodes").set("s", stray);
    expect(pageNodes(doc).map((node) => node.id)).toEqual(["a", "f", "s"]);
  });
});

describe("migrateNodes", () => {
  it("converts nodes of an older schema", () => {
    expect(migrateNodes([{ ...frame, frameType: "er" }, block], 0)).toEqual([frame, block]);
  });

  it("leaves nodes of the current schema (or a newer one) as they are", () => {
    const nodes = [{ ...frame, frameType: "er" }, block];
    expect(migrateNodes(nodes, PAGE_SCHEMA)).toEqual(nodes);
    expect(migrateNodes(nodes, PAGE_SCHEMA + 1)).toEqual(nodes);
  });
});
