import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { migrateNodes, pageDoc, pageNodes } from "./page-doc.ts";
import {
  isNewerPage,
  META,
  MIGRATION_ORIGIN,
  type MigrationStep,
  migratePage,
  PAGE_MIGRATIONS,
  PAGE_SCHEMA,
  pageSchema,
  SCHEMA_KEY,
} from "./page-schema.ts";

const frame = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "frame",
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  text: id,
  ...extra,
});
const block = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "rect",
  x: 16,
  y: 16,
  width: 96,
  height: 48,
  ...extra,
});

// A page as stored before schemas (schema 0).
const legacy = (nodes: Record<string, unknown>[]) => pageDoc(nodes, 0);

// Another replica of the document: what it holds, loaded on its own.
function replica(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}

function merge(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

describe("the registry", () => {
  it("numbers its steps 1, 2, 3… and ends at PAGE_SCHEMA", () => {
    expect(PAGE_MIGRATIONS.map((step) => step.to)).toEqual(
      PAGE_MIGRATIONS.map((_, index) => index + 1),
    );
    expect(PAGE_SCHEMA).toBe(PAGE_MIGRATIONS.length);
    expect(PAGE_SCHEMA).toBe(10);
    for (const step of PAGE_MIGRATIONS) expect(step.name).not.toBe("");
  });
});

describe("pageSchema", () => {
  it("is 0 when none is recorded, or nothing sensible is", () => {
    expect(pageSchema(new Y.Doc())).toBe(0);
    for (const value of ["1", -1, 1.5, null, Number.NaN]) {
      const doc = new Y.Doc();
      doc.getMap(META).set(SCHEMA_KEY, value);
      expect(pageSchema(doc), String(value)).toBe(0);
    }
    const doc = new Y.Doc();
    doc.getMap(META).set(SCHEMA_KEY, 7);
    expect(pageSchema(doc)).toBe(7);
    expect(isNewerPage(doc)).toBe(PAGE_SCHEMA < 7);
  });
});

describe("migratePage", () => {
  it("converts a page of schema 0 and records the schema", () => {
    const doc = legacy([frame("f", { frameType: "sequence" }), block("a", { parent: "f" })]);
    expect(migratePage(doc)).toBe(true);
    expect(pageSchema(doc)).toBe(PAGE_SCHEMA);
    expect(pageNodes(doc).map((node) => node.id)).toEqual(["f", "a"]);
  });

  it("is a no-op on a page at the current schema, or a newer one", () => {
    const doc = legacy([frame("f", { frameType: "flow" })]);
    migratePage(doc);
    const state = Y.encodeStateAsUpdate(doc);
    const updates = vi.fn();
    doc.on("update", updates);
    expect(migratePage(doc)).toBe(false);
    expect(updates).not.toHaveBeenCalled();
    expect(Y.encodeStateAsUpdate(doc)).toEqual(state);

    const newer = pageDoc([frame("f", { frameType: "flow" })], PAGE_SCHEMA + 1);
    expect(migratePage(newer)).toBe(false);
    expect(pageNodes(newer)[0]?.frameType).toBe("flow");
  });

  it("converts an empty page: only its schema is recorded", () => {
    const doc = new Y.Doc();
    expect(migratePage(doc)).toBe(true);
    expect(pageSchema(doc)).toBe(PAGE_SCHEMA);
    expect(doc.getMap("nodes").size).toBe(0);
  });

  it("makes one transaction on the document, with MIGRATION_ORIGIN", () => {
    for (const scratch of [false, true]) {
      const doc = legacy([frame("f", { frameType: "er" }), frame("g", { frameType: "mindmap" })]);
      const origins: unknown[] = [];
      doc.on("afterTransaction", (transaction: Y.Transaction) => {
        origins.push(transaction.origin);
      });
      migratePage(doc, { scratch });
      expect(origins, `scratch: ${scratch}`).toEqual([MIGRATION_ORIGIN]);
    }
  });

  it("runs the steps after the document's schema, in order", () => {
    const ran: number[] = [];
    const steps: MigrationStep[] = [1, 2, 3].map((to) => ({
      to,
      name: `step ${to}`,
      run: () => {
        ran.push(to);
      },
    }));
    const doc = new Y.Doc();
    doc.getMap(META).set(SCHEMA_KEY, 1);
    migratePage(doc, { steps });
    expect(ran).toEqual([2, 3]);
    expect(pageSchema(doc)).toBe(3);
    migratePage(doc, { steps });
    expect(ran).toEqual([2, 3]);
  });

  // Yjs keeps what a transaction did before it threw: a live document would
  // be stored and sent half converted. The steps run on a copy first.
  it("leaves a live document as it was when a step throws", () => {
    const steps: MigrationStep[] = [
      {
        to: 1,
        name: "renames",
        run: ({ write }) => write("a", { text: "renamed" }),
      },
      {
        to: 2,
        name: "breaks",
        run: () => {
          throw new Error("broken step");
        },
      },
    ];
    const doc = legacy([block("a", { text: "kept" })]);
    const state = Y.encodeStateAsUpdate(doc);
    const updates = vi.fn();
    doc.on("update", updates);
    expect(() => migratePage(doc, { steps })).toThrow("broken step");
    expect(updates).not.toHaveBeenCalled();
    expect(Y.encodeStateAsUpdate(doc)).toEqual(state);
    expect(pageSchema(doc)).toBe(0);
  });

  it("gives the same result in place (scratch) as on a copy", () => {
    const nodes = [frame("f", { frameType: "sequence" }), block("a", { parent: "f" })];
    const live = legacy(nodes);
    const scratch = legacy(nodes);
    migratePage(live);
    migratePage(scratch, { scratch: true });
    expect(pageNodes(live)).toEqual(pageNodes(scratch));
    expect(pageSchema(live)).toBe(pageSchema(scratch));
  });
});

describe("the context's helpers", () => {
  it("read, write, add and remove nodes, and name what they make the same everywhere", () => {
    const seen: Record<string, unknown> = {};
    const steps: MigrationStep[] = [
      {
        to: 1,
        name: "edits",
        run: (context) => {
          seen.list = context.list().map(([id]) => id);
          seen.fields = context.fields("a");
          seen.missing = context.fields("nope");
          context.write("a", { text: "Новое", x: 16, parent: undefined });
          context.write("nope", { text: "nothing" });
          const id = context.stableId("a/copy");
          seen.id = id;
          context.add(id, { ...block("x"), id: undefined, text: "Копия" }, "a");
          context.add(id, { text: "again" });
          context.remove("b");
        },
      },
      {
        to: 2,
        name: "names",
        run: (context) => {
          seen.later = context.stableId("a/copy");
        },
      },
    ];
    const doc = legacy([block("a", { parent: "f", text: "Старое" }), block("b"), block("c")]);
    // `b` listed twice in the z-order: removed, it goes from both places.
    doc.getArray<string>("order").push(["b"]);
    migratePage(doc, { steps });
    expect(seen.list).toEqual(["a", "b", "c"]);
    expect(seen.fields).toMatchObject({ type: "rect", text: "Старое", parent: "f" });
    expect(seen.missing).toBeNull();
    expect(seen.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(seen.later).not.toBe(seen.id);
    const nodes = pageNodes(doc);
    expect(nodes.map((node) => node.id)).toEqual(["a", seen.id, "c"]);
    expect(nodes[0]).toMatchObject({ text: "Новое" });
    expect(nodes[0]?.parent).toBeUndefined();
    expect(nodes[1]).toMatchObject({ type: "rect", text: "Копия" });
    expect(doc.getArray("order").toArray()).toEqual(["a", seen.id, "c"]);

    // Another document converted the same way names it the same.
    const other = legacy([block("a"), block("b"), block("c")]);
    migratePage(other, { steps });
    expect(pageNodes(other).map((node) => node.id)).toContain(seen.id);
  });
});

describe("step 1: frames have no type", () => {
  it("drops `frameType` from frames, and only from frames", () => {
    const doc = legacy([
      frame("s", { frameType: "sequence" }),
      frame("p", { frameType: "schema" }),
      frame("plain"),
      block("a", { parent: "s", frameType: "stray" }),
      { id: "seq", type: "sequence", x: 0, y: 0, width: 220, height: 200, parent: "s" },
    ]);
    migratePage(doc);
    const nodes = Object.fromEntries(pageNodes(doc).map((node) => [node.id, node]));
    expect(nodes.s).toEqual(frame("s"));
    expect(nodes.p).toEqual(frame("p"));
    expect(nodes.plain).toEqual(frame("plain"));
    // Not a frame: not this step's business.
    expect(nodes.a?.frameType).toBe("stray");
    expect(nodes.seq).toMatchObject({ type: "sequence", parent: "s" });
  });
});

// Two server instances may load and convert one page at once; their changes
// then merge (over Redis), each applied to the other's copy.
describe("two replicas converting one page at once", () => {
  it("merge into one converted page", () => {
    const stored = legacy([
      frame("s", { frameType: "sequence" }),
      frame("m", { frameType: "mindmap" }),
      block("a", { parent: "s" }),
    ]);
    const [a, b] = [replica(stored), replica(stored)];
    migratePage(a);
    migratePage(b);
    merge(a, b);
    for (const doc of [a, b]) {
      expect(pageSchema(doc)).toBe(PAGE_SCHEMA);
      expect(pageNodes(doc).map((node) => node.frameType)).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    }
    expect(pageNodes(a)).toEqual(pageNodes(b));
    // Converting either again changes nothing.
    expect(migratePage(a)).toBe(false);
  });

  // A step that makes nodes names them after what they come from: both
  // replicas make the same node, which merges into one; the z-order then
  // lists it twice — readers keep it once, where it comes first.
  it("make the same new nodes, listed once by the readers", () => {
    const steps: MigrationStep[] = [
      {
        to: 1,
        name: "a legend for every frame",
        run: ({ list, add, stableId }) => {
          for (const [id, node] of list()) {
            if (node.get("type") !== "frame") continue;
            add(stableId(`${id}/legend`), { type: "legend", parent: id, x: 0, y: 0 }, id);
          }
        },
      },
    ];
    const stored = legacy([frame("f"), block("a", { parent: "f" })]);
    const [a, b] = [replica(stored), replica(stored)];
    migratePage(a, { steps });
    migratePage(b, { steps });
    merge(a, b);
    const order = a.getArray<string>("order").toArray();
    const legend = order[1] as string;
    expect(order.filter((id) => id === legend)).toHaveLength(2);
    expect(a.getMap("nodes").size).toBe(3);
    for (const doc of [a, b]) {
      expect(pageNodes(doc).map((node) => node.id)).toEqual(["f", legend, "a"]);
      expect(pageNodes(doc)[1]).toMatchObject({ type: "legend", parent: "f" });
    }
  });
});

describe("step 2: stamps and legends belong to their frame", () => {
  // A sheet 1000 × 800 at the origin (a second one further right).
  const sheet = (id: string, x = 0, extra: Record<string, unknown> = {}) =>
    frame(id, { x, y: 0, width: 1000, height: 800, ...extra });
  const stamp = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: "stamp",
    x: 600,
    y: 624,
    width: 400,
    height: 176,
    ...extra,
  });
  const legend = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: "legend",
    x: 32,
    y: 656,
    width: 480,
    height: 112,
    ...extra,
  });
  const upTo = (schema: number) => PAGE_MIGRATIONS.filter((step) => step.to <= schema);
  // A page of schema 1 converted, its nodes by id.
  const converted = (nodes: Record<string, unknown>[]) => {
    const doc = pageDoc(nodes, 1);
    migratePage(doc);
    return Object.fromEntries(pageNodes(doc).map((node) => [String(node.id), node]));
  };

  it("moves a stamp into its frame with every field, in the corner of its half", () => {
    const fields = {
      line: true,
      title: "Схема",
      project: "ИС ПАД",
      version: "1.4",
      status: "approved",
      date: "2026-10-13",
      author: "М. Комлев",
      approver: "И. Козлова",
    };
    const nodes = converted([sheet("f"), stamp("s", { parent: "f", stamp: fields })]);
    expect(nodes.s).toBeUndefined();
    expect(nodes.f?.stamp).toEqual({ corner: "right", ...fields });
    // Its centre in the left half: the left corner.
    const left = converted([sheet("f"), stamp("s", { parent: "f", x: 32, stamp: {} })]);
    expect(left.f?.stamp).toEqual({ corner: "left" });
  });

  it("keeps a legend's hidden and frozen rows; a narrow one becomes brief", () => {
    const rows = [{ key: "line:sync", section: "links", label: "Синхронный вызов", count: 2 }];
    const nodes = converted([
      sheet("f"),
      legend("l", { parent: "f", legend: { narrow: true, hidden: ["port"], rows } }),
    ]);
    expect(nodes.l).toBeUndefined();
    expect(nodes.f?.legend).toEqual({ corner: "left", view: "brief", hidden: ["port"], rows });
    const plain = converted([sheet("f"), legend("l", { parent: "f", x: 700, legend: {} })]);
    expect(plain.f?.legend).toEqual({ corner: "right" });
  });

  it("puts one in a nested frame on its sheet, one on the page on the nearest sheet", () => {
    const nodes = converted([
      sheet("a"),
      sheet("b", 1200),
      frame("inner", { parent: "b", x: 1300, y: 100, width: 300, height: 200 }),
      legend("nested", { parent: "inner", x: 1310, y: 110, width: 100, height: 60 }),
      // On the page, nearer to «a»: its centre is 80 px from «a», 120 from «b».
      stamp("loose", { x: 1060, y: 100, width: 40, height: 40 }),
    ]);
    expect(nodes.nested).toBeUndefined();
    expect(nodes.loose).toBeUndefined();
    expect(nodes.inner?.legend).toBeUndefined();
    // «nested»'s centre (1360) is in the left half of «b» (1200–2200).
    expect(nodes.b?.legend).toEqual({ corner: "left" });
    expect(nodes.a?.stamp).toEqual({ corner: "right" });
  });

  it("drops them when there is no frame, and keeps the first of each per frame", () => {
    const none = converted([block("a"), stamp("s"), legend("l")]);
    expect(Object.keys(none)).toEqual(["a"]);
    const nodes = converted([
      sheet("f"),
      stamp("first", { parent: "f", stamp: { title: "Первый" } }),
      stamp("second", { parent: "f", x: 0, stamp: { title: "Второй" } }),
      legend("l1", { parent: "f", legend: { hidden: ["a"] } }),
      legend("l2", { parent: "f", legend: { hidden: ["b"] } }),
    ]);
    expect(Object.keys(nodes)).toEqual(["f"]);
    expect(nodes.f?.stamp).toEqual({ corner: "right", title: "Первый" });
    expect(nodes.f?.legend).toEqual({ corner: "left", hidden: ["a"] });
  });

  it("leaves pages without them as they were, and finds nothing to do a second time", () => {
    const doc = pageDoc([sheet("f"), block("a", { parent: "f" })], 1);
    const before = pageNodes(doc);
    migratePage(doc);
    expect(pageNodes(doc)).toEqual(before);
    // The step run again on what it made changes nothing.
    const twice = pageDoc([sheet("f"), stamp("s", { parent: "f" })], 1);
    migratePage(twice, { steps: upTo(2) });
    const once = pageNodes(twice);
    const step = PAGE_MIGRATIONS[1] as MigrationStep;
    migratePage(twice, { steps: [...upTo(2), { ...step, to: 3 }] });
    expect(pageNodes(twice)).toEqual(once);
  });

  it("converts copied nodes too (the clipboard, a .scribble v1 page)", () => {
    const nodes = migrateNodes([sheet("f"), stamp("s", { parent: "f", stamp: { line: true } })], 0);
    expect(nodes).toEqual([{ ...sheet("f"), stamp: { corner: "right", line: true } }]);
  });

  it("gives the same page on two replicas converting at once", () => {
    const stored = pageDoc(
      [
        sheet("f"),
        sheet("g", 1200),
        stamp("s", { parent: "f", stamp: { title: "Лист" } }),
        legend("l", { parent: "g", x: 1232, legend: { narrow: true } }),
        block("a", { parent: "f" }),
      ],
      1,
    );
    const [a, b] = [replica(stored), replica(stored)];
    migratePage(a);
    migratePage(b);
    merge(a, b);
    for (const doc of [a, b]) {
      expect(pageSchema(doc)).toBe(PAGE_SCHEMA);
      expect(pageNodes(doc).map((node) => node.id)).toEqual(["f", "g", "a"]);
    }
    expect(pageNodes(a)).toEqual(pageNodes(b));
    const [f, g] = pageNodes(a);
    expect(f?.stamp).toEqual({ corner: "right", title: "Лист" });
    expect(g?.legend).toEqual({ corner: "left", view: "brief" });
    expect(migratePage(a)).toBe(false);
  });
});

describe("schema 10: a boundary for text elements", () => {
  const text = { id: "t", type: "text", x: 0, y: 0, width: 80, height: 18, text: "Заголовок" };
  it("converts nothing: a text on a page at schema 9 stays as it is", () => {
    expect(migrateNodes([text], 9)).toEqual([text]);
    const doc = pageDoc([text], 9);
    expect(migratePage(doc)).toBe(true);
    expect(pageSchema(doc)).toBe(10);
    expect(pageNodes(doc)).toEqual([text]);
  });
  it("makes a page with texts newer than a client that stops at schema 9", () => {
    const doc = pageDoc([text]);
    expect(pageSchema(doc)).toBeGreaterThan(9);
  });
});

describe("schema 8: components are instances again", () => {
  const instance = block("i", { componentRef: "c1", text: "Kafka" });
  it("keeps the instances of pages at schema 7 or later", () => {
    expect(migrateNodes([instance], 7)).toEqual([instance]);
    const doc = pageDoc([instance], 7);
    expect(migratePage(doc)).toBe(true);
    expect(pageSchema(doc)).toBe(PAGE_SCHEMA);
    expect(pageNodes(doc)).toEqual([instance]);
  });
  it("leaves older pages to step 4, which makes instances plain blocks", () => {
    expect(migrateNodes([instance], 3)).toEqual([block("i", { text: "Kafka" })]);
  });
});
