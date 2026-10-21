import { describe, expect, it } from "vitest";
import { AGENT_FRAME_LABEL, AgentMarks, agentFrameTag } from "./agent-marks";
import type { EditRecord } from "./edits";

// An answer's block that added a frame with a diagram and renamed a block.
const records: EditRecord[] = [
  {
    index: 0,
    changes: [
      { kind: "add", id: "diagram", fields: { type: "sequence" } },
      { kind: "add", id: "sheet", fields: { type: "frame", text: "Оплата заказа" } },
    ],
  },
  {
    index: 1,
    changes: [{ kind: "set", id: "nginx", fields: { text: { before: "a", after: "b" } } }],
  },
];
const sheet = { id: "sheet", text: "Оплата заказа" };

describe("AgentMarks", () => {
  it("outlines what an answer added or changed until the next action", () => {
    const marks = new AgentMarks();
    marks.apply(records);
    expect([marks.get("diagram"), marks.get("sheet"), marks.get("nginx")]).toEqual([
      "added",
      "added",
      "changed",
    ]);
    expect(marks.clear()).toBe(true);
    expect(marks.size).toBe(0);
    expect(marks.clear()).toBe(false);
  });

  it("tags the agent's new frame while it is outlined, and only then", () => {
    const marks = new AgentMarks();
    const page = new Map([
      [sheet.id, sheet],
      ["other", { id: "other", text: "" }],
    ]);
    expect(marks.isNewFrame("sheet")).toBe(false);
    marks.apply(records);
    expect(marks.isNewFrame("sheet")).toBe(true);
    expect(marks.labelled(page)).toEqual([`Оплата заказа · ${AGENT_FRAME_LABEL}`]);
    // The next pointer down or key press: the tag clears with the outlines.
    marks.clear();
    expect(marks.isNewFrame("sheet")).toBe(false);
    expect(marks.labelled(page)).toEqual([]);
    // «Показать на холсте»: outlined, and tagged, again.
    marks.show(["sheet", "nginx"]);
    expect(marks.isNewFrame("sheet")).toBe(true);
    // A frame the agent did not add is never tagged.
    marks.show(["other"]);
    expect(marks.isNewFrame("other")).toBe(false);
    // Rolled back: no longer outlined.
    marks.forget(records);
    expect(marks.isNewFrame("sheet")).toBe(false);
  });
});

describe("agentFrameTag", () => {
  it("sits above the outline, its right edge on the outline's", () => {
    const frame = { x: 100, y: 200, width: 400, height: 300 };
    expect(agentFrameTag(frame, 120)).toEqual({ x: 370, y: 170, width: 136, height: 20 });
  });
});
