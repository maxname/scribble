import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addNode, readNodes } from "@/canvas/doc";
import { nodeBounds } from "@/canvas/geometry";
import { agentWork, partialEdits } from "./activity";
import { type AgentEdit, writeEdits } from "./edits";
import { resultFrameId } from "./result-frame";

const F = "ffffffff-0000-4000-8000-000000000001";
const G = "eeeeeeee-0000-4000-8000-000000000002";
const A = "aaaaaaaa-0000-4000-8000-000000000003";
const B = "bbbbbbbb-0000-4000-8000-000000000004";
const C = "cccccccc-0000-4000-8000-000000000005";
const L = "dddddddd-0000-4000-8000-000000000006";

function page() {
  const doc = new Y.Doc();
  addNode(doc, { type: "frame", x: 0, y: 0, width: 400, height: 400, text: "PROD" }, F);
  addNode(
    doc,
    { type: "frame", x: 32, y: 32, width: 200, height: 200, parent: F, text: "Inner" },
    G,
  );
  addNode(doc, { type: "rect", x: 48, y: 48, width: 64, height: 64, parent: G, text: "A" }, A);
  addNode(doc, { type: "rect", x: 800, y: 0, width: 64, height: 64, text: "B" }, B);
  addNode(doc, { type: "rect", x: 900, y: 0, width: 64, height: 64, text: "C" }, C);
  addNode(
    doc,
    {
      type: "line",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      startBinding: { nodeId: A, side: null },
      endBinding: { nodeId: B, side: null },
    },
    L,
  );
  return readNodes(doc);
}

describe("partialEdits", () => {
  it("takes the complete objects of a block still streaming", () => {
    const answer =
      'Предлагаю.\n<edits>\n[{"op":"set","id":"aaaaaaaa","text":"x {y}","style":{"bold":true}},\n{"op":"delete","id":"bb';
    expect(partialEdits(answer)).toEqual([
      { op: "set", id: "aaaaaaaa", text: "x {y}", style: { bold: true } },
    ]);
    expect(partialEdits("без правок")).toEqual([]);
  });
});

describe("agentWork", () => {
  it("locks the outermost frame of what it touches, its cursor on the last edit", () => {
    const work = agentWork(page(), [{ op: "set", id: "aaaaaaaa", text: "A2" }]);
    expect(work).toEqual({
      label: "правит «PROD»",
      place: "«PROD»",
      area: [F],
      box: { x: 0, y: 0, width: 400, height: 400 },
      cursor: { x: 80, y: 80 },
    });
  });

  it("locks loose blocks themselves and counts new blocks into the box", () => {
    const work = agentWork(page(), [
      { op: "add", key: "n", type: "rect", x: 1000, y: 0, width: 64, height: 64 },
      { op: "connect", from: "cccccccc", to: "n" },
    ]);
    expect(work.area).toEqual([C]);
    expect(work.label).toBe("правит схему");
    expect(work.box).toEqual({ x: 900, y: 0, width: 172, height: 64 });
    expect(work.cursor).toEqual({ x: 1040, y: 32 });
  });

  it("takes a line by the frames of its ends, or itself when one end is loose", () => {
    expect(agentWork(page(), [{ op: "set", id: L, text: "HTTP" }]).area).toEqual([L]);
    expect(agentWork(page(), [{ op: "delete", id: "eeeeeeee" }]).area).toEqual([F]);
  });

  it("does nothing without edits", () => {
    expect(agentWork(page(), [])).toMatchObject({ area: [], box: null, cursor: null });
  });
  it("reveals the actual laid out and relocated result frame before and after applying", () => {
    const nodes = page();
    const edits: AgentEdit[] = [
      {
        op: "add",
        key: "diagram",
        type: "sequence",
        x: 48,
        y: 48,
        width: 16,
        height: 16,
        mermaid:
          "sequenceDiagram\nactor U as User\nparticipant A as API\nparticipant D as DB\nU->>A: Open\nA->>D: Query",
      },
    ];
    const ids = { diagram: "result-diagram" };
    const preview = agentWork(nodes, edits, ids);
    const doc = new Y.Doc();
    for (const node of nodes) addNode(doc, node, node.id);
    writeEdits(doc, edits, ids);
    const after = readNodes(doc);
    const frame = after.find((n) => n.id === resultFrameId("result-diagram"));
    expect(frame).toBeDefined();
    if (!frame || !preview.box) throw new Error("missing agent result frame");
    expect(preview.box).toEqual(nodeBounds(frame));
    expect(preview.box.width).toBeGreaterThan(500);
    expect(agentWork(after, edits, ids).box).toEqual(preview.box);
    expect(readNodes(doc)).toEqual(after);
    doc.destroy();
  });
});
