import { describe, expect, it } from "vitest";
import { templateCopy } from "./templates";

const SEQUENCE = {
  id: "seq",
  type: "sequence",
  x: 64,
  y: 96,
  width: 660,
  height: 420,
  parent: "sheet",
  text: "Оплата заказа",
  room: { x: 0, y: 0, width: 660, height: 420 },
  sequence: {
    participants: [
      { id: "a", name: "Клиент", kind: "actor", tone: "blue" },
      { id: "b", name: "Postgres", kind: "database", tone: "green", ref: "db" },
      { id: "c", name: "Kafka", kind: "queue", tone: "orange", ref: "mq", refPage: "p2" },
      { id: "d", name: "Nginx", kind: "service", tone: "blue", ref: "lb", refPage: "p3" },
    ],
    items: [{ type: "message", id: "m1", from: "a", to: "b", text: "INSERT", kind: "sync" }],
  },
};

describe("a template's copy", () => {
  it("keeps the diagram's size, name, content and room — not its id, place or frame", () => {
    const copy = templateCopy(SEQUENCE, "p1", "p1");
    expect(copy).toMatchObject({
      type: "sequence",
      width: 660,
      height: 420,
      text: "Оплата заказа",
      room: { x: 0, y: 0, width: 660, height: 420 },
    });
    expect(copy).not.toHaveProperty("id");
    expect(copy).not.toHaveProperty("x");
    expect(copy).not.toHaveProperty("parent");
  });

  it("keeps its participants' blocks: named by their page when it goes to another", () => {
    const refs = (here: string) =>
      (
        (templateCopy(SEQUENCE, "p1", here)?.sequence ?? { participants: [] }) as {
          participants: { ref?: string; refPage?: string }[];
        }
      ).participants.map(({ ref, refPage }) => [ref, refPage]);
    // On its own page: as it was.
    expect(refs("p1")).toEqual([
      [undefined, undefined],
      ["db", undefined],
      ["mq", "p2"],
      ["lb", "p3"],
    ]);
    // On p2: its own page's block is now another page's, p2's are this page's.
    expect(refs("p2")).toEqual([
      [undefined, undefined],
      ["db", "p1"],
      ["mq", undefined],
      ["lb", "p3"],
    ]);
  });

  it("copies mind maps and data models as they are; anything else is no template", () => {
    const mindmap = { root: { id: "r", text: "Карта работ", children: [] } };
    expect(templateCopy({ type: "mindmap", width: 300, height: 200, mindmap }, "p1", "p2")).toEqual(
      { type: "mindmap", width: 300, height: 200, text: "", mindmap },
    );
    const er = { tables: [] };
    expect(templateCopy({ type: "datamodel", width: 1, height: 1, er }, "p1", "p1")?.er).toBe(er);
    expect(templateCopy({ type: "rect", width: 100, height: 60 }, "p1", "p1")).toBeNull();
    expect(templateCopy({ type: "sequence", width: 0, height: 60 }, "p1", "p1")).toBeNull();
    expect(templateCopy({ type: "sequence", height: 60 }, "p1", "p1")).toBeNull();
  });
});
