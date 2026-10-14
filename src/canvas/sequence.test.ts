import { describe, expect, it } from "vitest";
import {
  insertIndex,
  layoutSequence,
  moveItem,
  parseSequence,
  removeItem,
  removeParticipant,
  type SeqItem,
  sequenceHit,
  wrapItem,
} from "./sequence";
import { aliases, parseMermaidSequence, plantUmlToMermaid, toMermaid } from "./sequence-text";

const settings = parseSequence({
  participants: [
    { id: "u", name: "Клиент", kind: "actor", tone: "orange" },
    { id: "api", name: "Order API", kind: "service", tone: "blue" },
    { id: "db", name: "Postgres", kind: "database", tone: "green" },
  ],
  items: [
    { type: "message", id: "m1", from: "u", to: "api", text: "POST /pay", kind: "sync" },
    { type: "start", id: "f", op: "alt", text: "score < 0.7" },
    { type: "message", id: "m2", from: "api", to: "db", text: "INSERT", kind: "sync" },
    { type: "message", id: "m3", from: "db", to: "api", text: "id", kind: "reply" },
    { type: "else", id: "e", text: "иначе" },
    { type: "message", id: "m4", from: "api", to: "api", text: "log()", kind: "sync" },
    { type: "end", id: "x" },
    { type: "message", id: "m5", from: "api", to: "u", text: "200", kind: "reply" },
  ],
});

describe("parseSequence", () => {
  it("drops messages to unknown participants and closes open fragments", () => {
    const parsed = parseSequence({
      participants: [{ id: "a", name: "A" }],
      items: [
        { type: "message", id: "m", from: "a", to: "zz", text: "x" },
        { type: "start", id: "s", op: "loop", text: "" },
      ],
    });
    expect(parsed.items.map((item) => item.type)).toEqual(["start", "end"]);
    expect(parsed.participants[0]).toMatchObject({ kind: "service", tone: "blue" });
  });
});

describe("layoutSequence", () => {
  const layout = layoutSequence(settings, { x: 0, y: 0 });

  it("numbers messages and spaces participants", () => {
    expect(layout.messages.map((m) => m.number)).toEqual([1, 2, 3, 4, 5]);
    expect(layout.participants.map((p) => p.x)).toEqual([94, 314, 534]);
  });

  it("opens an activation on a call and closes it on the reply", () => {
    const db = layout.activations.find((a) => a.participant === "db");
    const m2 = layout.messages.find((m) => m.item.id === "m2");
    const m3 = layout.messages.find((m) => m.item.id === "m3");
    expect(db?.y1).toBe(m2?.y);
    expect(db?.y2).toBe(m3?.y);
    // The API's activation lasts from the first call to the last reply.
    const api = layout.activations.find(
      (a) => a.participant === "api" && a.y1 === layout.messages[0]?.y,
    );
    expect(api?.y2).toBe(layout.messages[4]?.y);
  });

  it("frames a fragment round its participants, with its split", () => {
    const [fragment] = layout.fragments;
    expect(fragment?.box.x).toBe(314 - 70);
    expect((fragment?.box.x ?? 0) + (fragment?.box.width ?? 0)).toBe(534 + 70);
    expect(fragment?.splits.map((split) => split.item.id)).toEqual(["e"]);
  });

  it("finds what is under the pointer and where to insert", () => {
    const m2 = layout.messages[1];
    expect(sequenceHit(layout, { x: 400, y: (m2?.y ?? 0) - 4 })).toEqual({ item: "m2" });
    expect(sequenceHit(layout, { x: 314, y: 40 })).toEqual({ participant: "api" });
    expect(insertIndex(layout, 0)).toBe(0);
    expect(insertIndex(layout, layout.height)).toBe(settings.items.length);
  });

  it("can leave the numbers out", () => {
    const plain = layoutSequence({ ...settings, numbered: false }, { x: 0, y: 0 });
    expect(plain.messages.every((m) => m.number === null)).toBe(true);
  });
});

describe("editing", () => {
  const ids = (items: SeqItem[]) => items.map((item) => item.id);

  it("moves a message, and a fragment as a whole", () => {
    expect(ids(moveItem(settings.items, "m1", 1) ?? [])).toEqual([
      "f",
      "m2",
      "m3",
      "e",
      "m4",
      "x",
      "m1",
      "m5",
    ]);
    expect(ids(moveItem(settings.items, "m5", -1) ?? [])).toEqual([
      "m1",
      "m5",
      "f",
      "m2",
      "m3",
      "e",
      "m4",
      "x",
    ]);
    expect(moveItem(settings.items, "m1", -1)).toBeNull();
  });

  it("unwraps a fragment and wraps an item", () => {
    expect(ids(removeItem(settings.items, "f"))).toEqual(["m1", "m2", "m3", "m4", "m5"]);
    expect(
      ids(wrapItem(settings.items, "m1", "loop", { start: "s", end: "t" })).slice(0, 3),
    ).toEqual(["s", "m1", "t"]);
  });

  it("removes a participant with its messages", () => {
    const left = removeParticipant(settings, "db");
    expect(left.items.some((item) => item.id === "m2")).toBe(false);
    expect(left.participants).toHaveLength(2);
  });
});

describe("Mermaid", () => {
  it("writes the scenario and reads it back with the same ids", () => {
    const { text, lines } = toMermaid(settings);
    expect(text).toContain("actor Клиент");
    expect(text).toContain("participant OA as Order API");
    expect(text).toContain("OA->>Postgres: INSERT");
    expect(text).toContain("Postgres-->>OA: id");
    expect(lines.get("m2")).toBe(text.split("\n").findIndex((line) => line.includes("INSERT")) + 1);
    let n = 0;
    const back = parseMermaidSequence(text, settings, () => `new${n++}`);
    expect(back.errors).toEqual([]);
    expect(back.settings.items.map((item) => item.id)).toEqual(
      settings.items.map((item) => item.id),
    );
    expect(back.settings.participants.map((p) => [p.id, p.kind])).toEqual([
      ["u", "actor"],
      ["api", "service"],
      ["db", "database"],
    ]);
  });

  it("takes new participants and reports bad lines", () => {
    const back = parseMermaidSequence(
      "sequenceDiagram\n  OA->>Kafka: order.paid\n  что-то не то\n  end",
      settings,
      () => "k",
    );
    expect(back.settings.participants.map((p) => p.name)).toEqual(["Order API", "Kafka"]);
    expect(back.settings.participants[1]?.kind).toBe("queue");
    expect(back.errors.map((error) => error.line)).toEqual([3, 4]);
  });

  it("makes short unique aliases", () => {
    const names = aliases([
      { id: "1", name: "Order API", kind: "service", tone: "blue" },
      { id: "2", name: "Orders Api", kind: "service", tone: "blue" },
    ]);
    expect([...names.values()]).toEqual(["OA", "OA2"]);
  });
});

describe("PlantUML import", () => {
  it("turns participants, arrows and blocks into Mermaid", () => {
    const { text, kinds } = plantUmlToMermaid(
      '@startuml\nactor User\nparticipant "Order API" as API\ndatabase DB\nUser -> API : pay\nAPI --> User : ok\n== later ==\nalt fail\nAPI ->> DB : log\nend\n@enduml',
    );
    expect(kinds.get("db")).toBe("database");
    const parsed = parseMermaidSequence(text, { participants: [], items: [] }, () =>
      crypto.randomUUID(),
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.settings.items.map((item) => item.type)).toEqual([
      "message",
      "message",
      "divider",
      "start",
      "message",
      "end",
    ]);
    expect(parsed.settings.participants.map((p) => p.name)).toEqual(["User", "Order API", "DB"]);
  });
});
