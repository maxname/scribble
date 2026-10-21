import { describe, expect, it } from "vitest";
import { AGENT_FRAME_LABEL, AgentMarks } from "./agent-marks";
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

  it("labels the agent's new frame while it is outlined, and only then", () => {
    const marks = new AgentMarks();
    expect(marks.frameLabel(sheet)).toBe("Оплата заказа");
    marks.apply(records);
    expect(marks.frameLabel(sheet)).toBe(`Оплата заказа · ${AGENT_FRAME_LABEL}`);
    const page = new Map([[sheet.id, sheet]]);
    expect(marks.labelled(page)).toEqual([`Оплата заказа · ${AGENT_FRAME_LABEL}`]);
    // The next pointer down or key press: the label clears with the outlines.
    marks.clear();
    expect(marks.frameLabel(sheet)).toBe("Оплата заказа");
    expect(marks.labelled(page)).toEqual([]);
    // «Показать на холсте»: outlined, and labelled, again.
    marks.show(["sheet", "nginx"]);
    expect(marks.frameLabel(sheet)).toBe(`Оплата заказа · ${AGENT_FRAME_LABEL}`);
    // A frame the agent did not add is never labelled; a nameless one reads «Фрейм».
    marks.show(["other"]);
    expect(marks.frameLabel({ id: "other", text: "" })).toBe("Фрейм");
    // Rolled back: no longer outlined.
    marks.forget(records);
    expect(marks.frameLabel(sheet)).toBe("Оплата заказа");
  });
});
