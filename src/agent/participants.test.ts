import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addNode, readNodes, writeNodeFields } from "@/canvas/doc";
import { type AgentEdit, writeEdits } from "./edits";
import { localParticipants } from "./participants";

const NGINX = "aaaaaaaa-0000-4000-8000-000000000001";

// A page with «Order API»; the agent draws a sequence with it and «Antifraud».
function answered() {
  const doc = new Y.Doc();
  addNode(doc, { type: "frame", x: 0, y: 0, width: 960, height: 640, text: "Схема" }, "f");
  addNode(
    doc,
    { type: "rect", x: 64, y: 96, width: 160, height: 64, parent: "f", text: "Order API" },
    NGINX,
  );
  const edits: AgentEdit[] = [
    {
      op: "add",
      key: "q",
      type: "sequence",
      x: 1200,
      y: 0,
      width: 16,
      height: 16,
      mermaid:
        "sequenceDiagram\n  participant OA as Order API\n  participant AF as Antifraud\n  OA->>AF: check",
    },
  ];
  const ids = { q: "seq" };
  writeEdits(doc, edits, ids);
  return { doc, proposal: { edits, ids } };
}

describe("localParticipants", () => {
  it("lists the participants of a sequence the answer added that stand for no block", () => {
    const { doc, proposal } = answered();
    expect(localParticipants(proposal, readNodes(doc))).toEqual([
      { sequence: "seq", participant: expect.any(String), name: "Antifraud" },
    ]);
  });

  it("drops one linked since, and a sequence gone since", () => {
    const { doc, proposal } = answered();
    const node = readNodes(doc).find((item) => item.id === "seq");
    if (node?.type !== "sequence" || !node.sequence) throw new Error("no sequence");
    addNode(doc, { type: "rect", x: 64, y: 256, width: 160, height: 64, text: "Antifraud" }, "af");
    writeNodeFields(doc, "seq", {
      sequence: {
        ...node.sequence,
        participants: node.sequence.participants.map((p) =>
          p.name === "Antifraud" ? { ...p, ref: "af" } : p,
        ),
      },
    });
    expect(localParticipants(proposal, readNodes(doc))).toEqual([]);
    expect(localParticipants(proposal, [])).toEqual([]);
  });

  it("lists a rewritten sequence's local participants too", () => {
    const { doc } = answered();
    const rewrite: AgentEdit[] = [
      {
        op: "set",
        id: "seq",
        mermaid:
          "sequenceDiagram\n  participant OA as Order API\n  participant B as Billing\n  OA->>B: pay",
      },
    ];
    writeEdits(doc, rewrite, {});
    expect(
      localParticipants({ edits: rewrite, ids: {} }, readNodes(doc)).map((p) => p.name),
    ).toEqual(["Billing"]);
  });
});
