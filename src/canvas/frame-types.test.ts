import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addNode, readNodes } from "./doc";
import { FRAME_TYPE_INFO, FRAME_TYPES, frameTypeOf, newFrameName } from "./frame-types";
import { parsePath } from "./svg-path";

describe("frame types", () => {
  it("reads a frame's type, a schema when it has none or an odd one", () => {
    expect(frameTypeOf({})).toBe("schema");
    expect(frameTypeOf({ frameType: "mindmap" })).toBe("mindmap");
    expect(frameTypeOf({ frameType: "gantt" })).toBe("schema");
  });

  it("keeps the type in the page document, frames only", () => {
    const doc = new Y.Doc();
    const box = { x: 0, y: 0, width: 160, height: 96 };
    addNode(doc, { type: "frame", ...box, frameType: "sequence" }, "f1");
    addNode(doc, { type: "frame", ...box, frameType: "schema" }, "f2");
    addNode(doc, { type: "rect", ...box, frameType: "er" } as never, "r1");
    const nodes = new Map(readNodes(doc).map((node) => [node.id, node]));
    expect(nodes.get("f1")).toMatchObject({ frameType: "sequence" });
    expect(nodes.get("f2")).not.toHaveProperty("frameType");
    expect(nodes.get("r1")).not.toHaveProperty("frameType");
  });

  it("names new frames by their type and gives each a drawable icon", () => {
    expect(newFrameName("schema", 2)).toBe("Фрейм 3");
    expect(newFrameName("sequence", 0)).toBe("Последовательность 1");
    for (const type of FRAME_TYPES) {
      expect(parsePath(FRAME_TYPE_INFO[type].icon).length).toBeGreaterThan(0);
    }
  });
});
