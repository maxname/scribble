import { describe, expect, it } from "vitest";
import type { StyledNode } from "./doc";
import { frameTree } from "./frames";
import {
  deleteChoices,
  detachReferrers,
  localCopy,
  participantMessages,
  referrerLabel,
  referrersOf,
  resolveRefs,
} from "./refs";
import type { Participant, SequenceSettings } from "./sequence";
import { DEFAULT_STYLE } from "./style";

const block = (id: string, extra: Partial<StyledNode> = {}): StyledNode =>
  ({
    id,
    type: "shape",
    kind: "server",
    x: 0,
    y: 0,
    width: 128,
    height: 80,
    style: DEFAULT_STYLE,
    text: id,
    ...extra,
  }) as StyledNode;

describe("resolveRefs", () => {
  it("shows the block's form, words and icons", () => {
    const nodes = resolveRefs([
      block("api", { kind: "service", text: "Orders API", icons: ["i1"] } as Partial<StyledNode>),
      block("copy", {
        type: "rect",
        kind: undefined,
        ref: "api",
        text: "old",
        x: 300,
      } as Partial<StyledNode>),
    ]);
    expect(nodes[1]).toMatchObject({
      type: "shape",
      kind: "service",
      text: "Orders API",
      icons: ["i1"],
      x: 300,
      ref: "api",
    });
  });

  it("keeps its own when the block is gone or is a reference itself", () => {
    const lost = block("copy", { ref: "gone", text: "Своё" } as Partial<StyledNode>);
    expect(resolveRefs([lost])[0]).toBe(lost);
    const chain = [
      block("a"),
      block("b", { ref: "a" } as Partial<StyledNode>),
      block("c", { ref: "b", text: "c" } as Partial<StyledNode>),
    ];
    expect(resolveRefs(chain)[2]?.text).toBe("c");
  });

  it("makes a local copy without the link", () => {
    expect(localCopy(block("api", { text: "API" }))).toMatchObject({
      ref: null,
      text: "API",
      kind: "server",
    });
  });
});

describe("referrersOf", () => {
  const nodes = [
    block("pay", {
      type: "frame",
      kind: undefined,
      text: "Оплата заказа",
      width: 800,
      height: 600,
    } as Partial<StyledNode>),
    block("api", { text: "Airflow" }),
    block("copy", { ref: "api", parent: "pay", text: "Airflow" } as Partial<StyledNode>),
    block("jump", { link: { page: "p1", frame: "pay" }, text: "Касса" } as Partial<StyledNode>),
  ];
  const tree = frameTree(nodes);

  it("finds references to blocks and links to sheets", () => {
    const refs = referrersOf(nodes, tree, new Set(["api"]), "p1");
    expect(refs).toEqual([
      { id: "copy", target: "api", kind: "ref", frame: "Оплата заказа", name: "Airflow" },
    ]);
    expect(referrerLabel(refs[0] as never, false)).toBe("Оплата заказа · ссылка «Airflow»");
    const sheets = referrersOf(nodes, tree, new Set(["pay", "copy"]), "p1");
    expect(sheets.map((ref) => ref.id)).toEqual(["jump"]);
  });

  it("ignores what is deleted along", () => {
    expect(referrersOf(nodes, tree, new Set(["api", "copy"]), "p1")).toEqual([]);
  });
});

describe("deleteChoices", () => {
  it("words both ways for what refers to the block (3.5)", () => {
    expect(
      deleteChoices([
        { kind: "participant", messages: 3 },
        { kind: "ref", messages: 0 },
      ]),
    ).toEqual({
      local: "Участник и ссылка останутся, но станут локальными — без связи с блоком.",
      everywhere:
        "Участник пропадёт из диаграммы вместе с его сообщениями (3). Ссылка пропадёт вместе с блоком.",
    });
    expect(deleteChoices([{ kind: "ref", messages: 0 }]).local).toBe(
      "Ссылка останется, но станет локальной — без связи с блоком.",
    );
    expect(
      deleteChoices([
        { kind: "participant", messages: 1 },
        { kind: "participant", messages: 2 },
      ]).everywhere,
    ).toBe("Участники пропадут из диаграмм вместе с их сообщениями (3).");
    expect(deleteChoices([{ kind: "sheet", messages: 0 }])).toEqual({
      local: "Переходы останутся и покажут, что лист удалён.",
      everywhere: "Переходы на этот лист пропадут.",
    });
  });
});

describe("detachReferrers", () => {
  const seq = (participants: Participant[]) =>
    block("seq", {
      type: "sequence",
      kind: undefined,
      width: 600,
      height: 400,
      sequence: {
        participants,
        items: [
          { type: "message", id: "m1", from: "p1", to: "p2", text: "GET", kind: "sync" },
          { type: "message", id: "m2", from: "p2", to: "p3", text: "SQL", kind: "sync" },
        ],
      },
    } as Partial<StyledNode>);
  const nodes = [
    block("api", { kind: "service", text: "Orders API", icons: ["i1"] }),
    block("db", { kind: "database", text: "Postgres" }),
    block("copy", { ref: "api", text: "Orders API" } as Partial<StyledNode>),
    seq([
      { id: "p1", name: "Client", kind: "actor", tone: "blue" },
      { id: "p2", name: "old name", kind: "service", tone: "green", ref: "api" },
      { id: "p3", name: "DB", kind: "database", tone: "violet", ref: "db" },
    ]),
  ];
  const tree = frameTree(nodes);
  const referrers = referrersOf(nodes, tree, new Set(["api", "db"]), "p1");

  it("counts a participant's messages", () => {
    const counts = referrers.map((referrer) => participantMessages(nodes, referrer));
    // copy (a reference), p2 (two messages), p3 (one).
    expect(counts).toEqual([0, 2, 1]);
  });

  it("leaves out participants standing for another page's block of that id", () => {
    const elsewhere = [
      ...nodes.slice(0, 2),
      seq([
        { id: "p2", name: "API", kind: "service", tone: "green", ref: "api", refPage: "p2" },
        { id: "p3", name: "DB", kind: "database", tone: "violet", ref: "db", refPage: "p1" },
      ]),
    ];
    const found = referrersOf(elsewhere, frameTree(elsewhere), new Set(["api", "db"]), "p1");
    expect(found.map((ref) => ref.participant)).toEqual(["p3"]);
  });

  it("«только этот блок»: references keep what they show, participants their name and icon", () => {
    const { writes, deleted } = detachReferrers(nodes, referrers, "local");
    expect(deleted).toEqual([]);
    expect(writes.get("copy")).toMatchObject({ ref: null, text: "Orders API", kind: "service" });
    // Both participants of the diagram in one write, the messages kept.
    const sequence = writes.get("seq")?.sequence as SequenceSettings;
    expect(sequence.participants).toEqual([
      { id: "p1", name: "Client", kind: "actor", tone: "blue" },
      { id: "p2", name: "Orders API", kind: "service", tone: "green", icons: ["i1"] },
      { id: "p3", name: "Postgres", kind: "database", tone: "violet" },
    ]);
    expect(sequence.items).toHaveLength(2);
  });

  it("«везде»: references go, participants go with their messages", () => {
    const { writes, deleted } = detachReferrers(nodes, referrers, "everywhere");
    expect(deleted).toEqual(["copy"]);
    const sequence = writes.get("seq")?.sequence as SequenceSettings;
    expect(sequence.participants.map((p) => p.id)).toEqual(["p1"]);
    expect(sequence.items).toEqual([]);
  });

  it("drops a link to a deleted sheet only «везде»", () => {
    const sheets = [
      block("pay", { type: "frame", kind: undefined, text: "Оплата" } as Partial<StyledNode>),
      block("jump", { link: { page: "p1", frame: "pay" } } as Partial<StyledNode>),
    ];
    const found = referrersOf(sheets, frameTree(sheets), new Set(["pay"]), "p1");
    expect(detachReferrers(sheets, found, "local").writes.size).toBe(0);
    expect(detachReferrers(sheets, found, "everywhere").writes.get("jump")).toEqual({
      link: null,
    });
  });
});
