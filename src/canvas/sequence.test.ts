import { describe, expect, it } from "vitest";
import {
  insertIndex,
  insertParticipant,
  layoutSequence,
  messageNumber,
  moveItem,
  moveItemTo,
  moveParticipantTo,
  type Participant,
  parseSequence,
  participantKindOfShape,
  participantsFromBlocks,
  removeItem,
  removeParticipant,
  SEQ_EMPTY,
  type SeqItem,
  sequenceHit,
  wrapItem,
} from "./sequence";
import {
  aliases,
  isMermaidSequence,
  parseMermaidSequence,
  plantUmlToMermaid,
  toMermaid,
} from "./sequence-text";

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
  it("keeps a participant's page only with its block", () => {
    const { participants } = parseSequence({
      participants: [
        { id: "a", name: "A", ref: "b1", refPage: "page-2" },
        { id: "b", name: "B", refPage: "page-2" },
        { id: "c", name: "C", ref: "b3", refPage: 7 },
      ],
      items: [],
    });
    expect(participants.map((p) => [p.ref, p.refPage])).toEqual([
      ["b1", "page-2"],
      [undefined, undefined],
      ["b3", undefined],
    ]);
  });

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

  it("draws no activation bars when they are off: arrows meet the lifelines", () => {
    const bare = layoutSequence({ ...settings, activations: false }, { x: 0, y: 0 });
    expect(bare.activations).toEqual([]);
    const lifeline = new Map(bare.participants.map((p) => [p.participant.id, p.x]));
    for (const message of bare.messages) {
      expect(message.x1).toBe(lifeline.get(message.item.from));
      if (!message.self) expect(message.x2).toBe(lifeline.get(message.item.to));
    }
    // Rows stay where they were.
    expect(bare.messages.map((m) => m.y)).toEqual(layout.messages.map((m) => m.y));
  });

  it("dashes replies unless they are drawn solid", () => {
    const dashed = (l: typeof layout) => l.messages.filter((m) => m.dashed).map((m) => m.item.id);
    expect(dashed(layout)).toEqual(["m3", "m5"]);
    expect(dashed(layoutSequence({ ...settings, replies: "solid" }, { x: 0, y: 0 }))).toEqual([]);
  });

  it("spaces rows and columns by the density", () => {
    const dense = layoutSequence({ ...settings, density: "dense" }, { x: 0, y: 0 });
    const wide = layoutSequence({ ...settings, density: "wide" }, { x: 0, y: 0 });
    expect(dense.column).toBe(176);
    expect(layout.column).toBe(220);
    expect(wide.column).toBe(275);
    expect(wide.participants.map((p) => p.x)).toEqual([94, 369, 644]);
    expect(dense.width).toBeLessThan(layout.width);
    expect(wide.width).toBeGreaterThan(layout.width);
    expect(dense.height).toBeLessThan(layout.height);
    expect(wide.height).toBeGreaterThan(layout.height);
    // Dense rows keep their words clear of the next row's.
    const gaps = dense.messages.slice(1).map((m, i) => m.y - (dense.messages[i]?.y ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(32);
  });

  it("keeps room for the first participant while empty", () => {
    const empty = layoutSequence({ participants: [], items: [] }, { x: 0, y: 0 });
    expect(empty.width).toBe(SEQ_EMPTY.width);
    expect(empty.height).toBe(SEQ_EMPTY.height);
    const one = layoutSequence(
      { participants: [settings.participants[0] as Participant], items: [] },
      { x: 0, y: 0 },
    );
    expect(one.width).toBeLessThan(SEQ_EMPTY.width);
  });
});

describe("display settings", () => {
  it("are read with their defaults left out", () => {
    const parsed = parseSequence({
      participants: [],
      items: [],
      activations: false,
      replies: "solid",
      density: "wide",
      numbered: false,
    });
    expect(parsed).toMatchObject({
      activations: false,
      replies: "solid",
      density: "wide",
      numbered: false,
    });
    const plain = parseSequence({ activations: true, replies: "dotted", density: "normal" });
    expect(Object.keys(plain).sort()).toEqual(["items", "participants"]);
  });

  it("stay when the scenario is replaced from text", () => {
    const shown = { ...settings, activations: false as const, density: "dense" as const };
    const back = parseMermaidSequence("sequenceDiagram\n  A->>B: hi", shown, () => "n");
    expect(back.settings).toMatchObject({ activations: false, density: "dense", numbered: false });
  });

  it("know Mermaid's sequence text", () => {
    expect(isMermaidSequence("\n%% a comment\nsequenceDiagram\n  A->>B: x")).toBe(true);
    expect(isMermaidSequence("flowchart LR\n  A-->B")).toBe(false);
    expect(isMermaidSequence("")).toBe(false);
  });
});

describe("a message left out of the numbers", () => {
  const items = settings.items.map((item) =>
    item.id === "m2" ? { ...item, numbered: false as const } : item,
  );
  const unnumbered = parseSequence({ ...settings, items });

  it("is read and kept from text", () => {
    expect(unnumbered.items.find((item) => item.id === "m2")).toMatchObject({ numbered: false });
    const back = parseMermaidSequence(toMermaid(unnumbered).text, unnumbered, () => "n");
    expect(back.settings.items.find((item) => item.id === "m2")).toMatchObject({
      numbered: false,
    });
  });

  it("gets no number, and the next takes it", () => {
    const layout = layoutSequence(unnumbered, { x: 0, y: 0 });
    expect(layout.messages.map((m) => [m.item.id, m.number])).toEqual([
      ["m1", 1],
      ["m2", null],
      ["m3", 2],
      ["m4", 3],
      ["m5", 4],
    ]);
    expect(messageNumber(unnumbered, "m3")).toBe(2);
    expect(messageNumber(unnumbered, "m2")).toBeNull();
    expect(messageNumber({ ...unnumbered, numbered: false }, "m3")).toBeNull();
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

  it("moves an item to a row: into a fragment, a fragment whole, never into itself", () => {
    // m5 dropped before m2: into the alt's first branch.
    expect(ids(moveItemTo(settings.items, "m5", 2) ?? [])).toEqual([
      "m1",
      "f",
      "m5",
      "m2",
      "m3",
      "e",
      "m4",
      "x",
    ]);
    // The fragment dropped at the end, with all it holds.
    expect(ids(moveItemTo(settings.items, "f", settings.items.length) ?? [])).toEqual([
      "m1",
      "m5",
      "f",
      "m2",
      "m3",
      "e",
      "m4",
      "x",
    ]);
    // Where it is, inside itself, or an else/end alone: nothing.
    expect(moveItemTo(settings.items, "m1", 0)).toBeNull();
    expect(moveItemTo(settings.items, "m1", 1)).toBeNull();
    expect(moveItemTo(settings.items, "f", 3)).toBeNull();
    expect(moveItemTo(settings.items, "e", 0)).toBeNull();
  });

  it("reorders participants by slot, the messages keeping their order", () => {
    const names = (list: readonly Participant[] | null) => (list ?? []).map((p) => p.id);
    // The client after Postgres (slot 3: after the last).
    const moved = moveParticipantTo(settings.participants, "u", 3);
    expect(names(moved)).toEqual(["api", "db", "u"]);
    // Postgres first.
    expect(names(moveParticipantTo(settings.participants, "db", 0))).toEqual(["db", "u", "api"]);
    // Dropped next to itself: no change.
    expect(moveParticipantTo(settings.participants, "api", 1)).toBeNull();
    expect(moveParticipantTo(settings.participants, "api", 2)).toBeNull();
    // Its lifeline moves, its messages stay the same and in order.
    const next = parseSequence({ ...settings, participants: moved });
    expect(next.items).toEqual(settings.items);
    const laid = layoutSequence(next, { x: 0, y: 0 });
    const client = laid.participants.find((p) => p.participant.id === "u");
    expect(client?.x).toBe(534);
    expect(laid.messages[0]?.x1).toBeGreaterThan(laid.messages[0]?.x2 ?? 0);
  });

  it("puts a new participant at its place, those right of it shifting", () => {
    const added: Participant = { id: "k", name: "Kafka", kind: "queue", tone: "grey" };
    expect(insertParticipant(settings.participants, 1, added).map((p) => p.id)).toEqual([
      "u",
      "k",
      "api",
      "db",
    ]);
    expect(insertParticipant(settings.participants, 9, added).at(-1)?.id).toBe("k");
  });

  it("turns blocks into linked participants, left to right", () => {
    let n = 0;
    const made = participantsFromBlocks(
      [
        { id: "pg", name: "Postgres", kind: "database", x: 600, y: 0, width: 96, height: 80 },
        { id: "web", name: "Web", x: 0, y: 200, width: 160, height: 96 },
        { id: "user", name: "Клиент", kind: "user", x: 0, y: 0, width: 64, height: 80 },
        { id: "bus", name: "Kafka", kind: "queue", x: 300, y: 0, width: 128, height: 48 },
        { id: "linked", name: "Order API", x: 900, y: 0, width: 160, height: 96 },
      ],
      [{ id: "o", name: "Order API", kind: "service", tone: "blue", ref: "linked" }],
      () => `p${n++}`,
    );
    expect(made.map((p) => [p.name, p.kind, p.ref])).toEqual([
      ["Клиент", "actor", "user"],
      ["Web", "service", "web"],
      ["Kafka", "queue", "bus"],
      ["Postgres", "database", "pg"],
    ]);
    // Tones not taken yet, one each.
    expect(new Set(made.map((p) => p.tone)).size).toBe(4);
    expect(made.some((p) => p.tone === "blue")).toBe(false);
    expect(participantKindOfShape("cloud")).toBe("external");
    expect(participantKindOfShape(undefined)).toBe("service");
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
