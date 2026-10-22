import type { ProjectPageBlocks } from "@shared/page-blocks";
import { describe, expect, it } from "vitest";
import {
  blockIndex,
  blockSheets,
  crossLink,
  crossPage,
  linkElsewhere,
  linkKey,
  matchesQuery,
  NO_INDEX,
  participantFor,
  participantKey,
  participantsFor,
  pickerGroups,
  shownParticipant,
} from "./participant-links";
import { MAX_PARTICIPANTS, type Participant } from "./sequence";

const PAGES: ProjectPageBlocks[] = [
  {
    id: "here",
    name: "Схема",
    blocks: [{ id: "local", name: "Шлюз", form: "rect", frame: null }],
  },
  {
    id: "p2",
    name: "Хранилища",
    blocks: [
      { id: "db", name: "Postgres", form: "database", icons: ["pg"], frame: "PROD" },
      { id: "q", name: "", form: "queue", frame: null },
      { id: "odd", name: "Странный", form: "hexagon", frame: null },
    ],
  },
  { id: "p3", name: "Пусто", blocks: [] },
];

const seq = (overrides: Partial<Participant> = {}): Participant => ({
  id: "a",
  name: "Старое имя",
  kind: "service",
  tone: "blue",
  ...overrides,
});

describe("the block index", () => {
  const index = blockIndex(PAGES, "here");

  it("holds the other pages' blocks as shown", () => {
    expect(index.loaded).toBe(true);
    expect(index.pages.map((page) => page.id)).toEqual(["p2", "p3"]);
    expect(index.get("p2", "db")).toEqual({
      id: "db",
      page: "p2",
      pageName: "Хранилища",
      name: "Postgres",
      kind: "database",
      form: "База данных",
      icons: ["pg"],
      frame: "PROD",
    });
    // No words: the form's name; an unknown form reads as a rectangle.
    expect(index.get("p2", "q")).toMatchObject({ name: "Очередь", kind: "queue" });
    expect(index.get("p2", "odd")).toMatchObject({ form: "Прямоугольник", kind: "service" });
    expect(index.get("here", "local")).toBeNull();
    expect(blockIndex(undefined, "here")).toBe(NO_INDEX);
  });

  it("links a participant across pages, shows its block and says when it is lost", () => {
    const linked = seq({ ref: "db", refPage: "p2" });
    expect(crossPage(linked, "here")).toBe(true);
    // Its own page's block: a local link.
    expect(crossPage(seq({ ref: "db", refPage: "here" }), "here")).toBe(false);
    expect(crossLink(seq({ ref: "local" }), index, "here")).toBeNull();
    const link = crossLink(linked, index, "here");
    expect(link).toMatchObject({ lost: false, block: { name: "Postgres" } });
    expect(shownParticipant(linked, link)).toMatchObject({ name: "Postgres", icons: ["pg"] });
    // A block missing from the index: lost, its own name shown.
    const gone = seq({ ref: "deleted", refPage: "p2" });
    const lost = crossLink(gone, index, "here");
    expect(lost).toEqual({ block: null, lost: true });
    expect(shownParticipant(gone, lost)).toBe(gone);
    // Before the index comes nothing is lost yet.
    expect(crossLink(gone, NO_INDEX, "here")).toEqual({ block: null, lost: false });
  });

  it("keys participants by their block", () => {
    expect(participantKey(seq(), "here")).toBeNull();
    expect(participantKey(seq({ ref: "local" }), "here")).toBe("local");
    expect(participantKey(seq({ ref: "db", refPage: "p2" }), "here")).toBe("p2/db");
    expect(participantKey(seq({ ref: "db", refPage: "here" }), "here")).toBe("db");
    expect(linkKey(null, "x")).toBe("x");
  });
});

describe("participants for blocks of other pages", () => {
  const index = blockIndex(PAGES, "here");
  const db = index.get("p2", "db");
  const queue = index.get("p2", "q");
  if (!db || !queue) throw new Error("index");
  let n = 0;
  const newId = () => `n${++n}`;

  it("keeps the name, kind and icon as its own, with a free tone", () => {
    expect(participantFor(db, [seq({ tone: "orange" })], () => "x")).toEqual({
      id: "x",
      name: "Postgres",
      kind: "database",
      tone: "blue",
      ref: "db",
      refPage: "p2",
      icons: ["pg"],
    });
  });

  it("links an existing participant, keeping its caption and colour", () => {
    const own = seq({ caption: "v2", tone: "green", icons: ["old"], ref: "local" });
    expect(linkElsewhere(own, queue)).toEqual({
      id: "a",
      name: "Очередь",
      caption: "v2",
      kind: "queue",
      tone: "green",
      ref: "q",
      refPage: "p2",
    });
  });

  it("skips blocks already standing there and stops at the limit", () => {
    const existing = [seq({ ref: "db", refPage: "p2" })];
    expect(participantsFor([db, queue, queue], existing, "here", newId).map((p) => p.ref)).toEqual([
      "q",
    ]);
    const full = Array.from({ length: MAX_PARTICIPANTS }, (_, i) => seq({ id: `p${i}` }));
    expect(participantsFor([queue], full, "here", newId)).toEqual([]);
  });
});

describe("pickers", () => {
  const index = blockIndex(PAGES, "here");
  const here = [
    { id: "local", name: "Шлюз", form: "Прямоугольник", frame: "Вход" },
    { id: "ёж", name: "Ёжик", form: "Сервис", frame: null },
  ];

  it("matches every word, ignoring case and ё", () => {
    expect(matchesQuery(["Ёжик", "Сервис"], "ежик сер")).toBe(true);
    expect(matchesQuery(["Ёжик"], "ежик кот")).toBe(false);
    expect(matchesQuery(["x"], "  ")).toBe(true);
  });

  it("lists this page's blocks, then the other pages', page by page", () => {
    const all = pickerGroups(here, index, "");
    expect(all.here.map((block) => block.id)).toEqual(["local", "ёж"]);
    expect(all.pages.map((page) => [page.id, page.blocks.map((block) => block.id)])).toEqual([
      ["p2", ["db", "q", "odd"]],
    ]);
    // A page's name finds its blocks; taken ones are left out.
    const found = pickerGroups(here, index, "хранилища", new Set(["p2/q"]));
    expect(found.here).toEqual([]);
    expect(found.pages[0]?.blocks.map((block) => block.id)).toEqual(["db", "odd"]);
    expect(pickerGroups(here, index, "шлюз", new Set(["local"])).here).toEqual([]);
    expect(pickerGroups(here, index, "вход").here.map((block) => block.id)).toEqual(["local"]);
  });
});

describe("blockSheets", () => {
  it("counts the sheets showing a block, its own first", () => {
    const sheet: Record<string, string> = { pg: "A", seq: "B", copy: "A", other: "C" };
    const nodes: Parameters<typeof blockSheets>[1] = [
      { id: "pg" },
      { id: "copy", ref: "pg" },
      {
        id: "seq",
        sequence: {
          participants: [
            { id: "p", name: "PG", kind: "database" as const, tone: "blue" as const, ref: "pg" },
          ],
        },
      },
      { id: "other" },
    ];
    expect(blockSheets("pg", nodes, (id) => sheet[id])).toBe(2);
    expect(blockSheets("other", nodes, (id) => sheet[id])).toBe(1);
  });
});
