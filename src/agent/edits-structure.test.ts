// The agent's edits on a page's structure: containers (added with their
// settings, «В контейнер», settings changed, laid out), bundles of links,
// frames growing with what the answer puts in them, data models rewritten
// from text — each written, rolled back (with what others did since left
// alone) and applied again.
import { toErDdl } from "@shared/er-model";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { NEW_BUNDLE } from "@/canvas/bundle";
import { gatherBundle } from "@/canvas/bundle-doc";
import { parseContainer } from "@/canvas/container";
import { addNode, readNodes, updateNodeText, writeNodeFields } from "@/canvas/doc";
import { parseEr } from "@/canvas/er-diagram";
import { type AgentEdit, rollbackEdits, writeEdits } from "./edits";

const F = "ffffffff-0000-4000-8000-000000000001";
const A = "aaaaaaaa-0000-4000-8000-000000000002";
const B = "bbbbbbbb-0000-4000-8000-000000000003";

const byId = (doc: Y.Doc) => new Map(readNodes(doc).map((node) => [node.id, node]));
const stored = (doc: Y.Doc, id: string) =>
  doc.getMap<Y.Map<unknown>>("nodes").get(id)?.toJSON() as Record<string, unknown> | undefined;
const order = (doc: Y.Doc) => doc.getArray<string>("order").toArray();

// A sheet with two blocks.
function sheet() {
  const doc = new Y.Doc();
  addNode(doc, { type: "frame", x: 0, y: 0, width: 960, height: 640, text: "PROD" }, F);
  addNode(doc, { type: "rect", x: 64, y: 96, width: 160, height: 64, parent: F, text: "Nginx" }, A);
  addNode(doc, { type: "rect", x: 320, y: 96, width: 160, height: 64, parent: F, text: "API" }, B);
  return doc;
}

describe("containers", () => {
  it("adds a container with its settings and puts blocks into it", () => {
    const doc = sheet();
    const before = readNodes(doc);
    const { records, skipped } = writeEdits(
      doc,
      [
        {
          op: "add",
          key: "c",
          type: "container",
          text: "DMZ",
          x: 512,
          y: 256,
          width: 320,
          height: 192,
          parent: F,
          container: { zone: "dmz", encryption: "mTLS", border: "dashed", color: "#6FB08C" },
        },
        {
          op: "add",
          key: "n",
          type: "shape",
          kind: "server",
          text: "Gateway",
          x: 544,
          y: 304,
          width: 128,
          height: 64,
          parent: "c",
        },
      ],
      { c: "c-id", n: "n-id" },
    );
    expect(skipped).toEqual([]);
    const container = byId(doc).get("c-id");
    if (container?.type !== "container") throw new Error("no container");
    expect(container.parent).toBe(F);
    expect(container.container).toMatchObject({
      layout: "free",
      zone: "dmz",
      encryption: { on: true, protocol: "mTLS" },
      border: "dashed",
      color: "#6fb08c",
      ownColor: true,
    });
    expect(byId(doc).get("n-id")).toMatchObject({ parent: "c-id", kind: "server" });
    expect(rollbackEdits(doc, records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
  });

  it("keeps containers four deep, diagrams on their sheet and frames on the page", () => {
    const doc = sheet();
    const chain: AgentEdit[] = [1, 2, 3, 4].map((level) => ({
      op: "add",
      key: `c${level}`,
      type: "container",
      text: `Уровень ${level}`,
      x: 16 * level,
      y: 16 * level,
      width: 640 - 32 * level,
      height: 480 - 32 * level,
      parent: level === 1 ? F : `c${level - 1}`,
    }));
    const ids = { c1: "c1", c2: "c2", c3: "c3", c4: "c4", c5: "c5", r: "r", q: "q", f: "f" };
    const { skipped } = writeEdits(
      doc,
      [
        ...chain,
        // A fifth container is one too many; a block in the fourth is fine.
        {
          op: "add",
          key: "c5",
          type: "container",
          x: 96,
          y: 96,
          width: 96,
          height: 96,
          parent: "c4",
        },
        { op: "add", key: "r", type: "rect", x: 96, y: 96, width: 64, height: 48, parent: "c4" },
        // A diagram named into a container goes on its sheet.
        {
          op: "add",
          key: "q",
          type: "sequence",
          x: 32,
          y: 48,
          width: 16,
          height: 16,
          parent: "c2",
          mermaid: "sequenceDiagram\n  A->>B: hi",
        },
        // A frame stands on the page.
        { op: "add", key: "f", type: "frame", x: 1200, y: 0, width: 640, height: 480, parent: F },
        // A block cannot go where it does not fit, nor into a missing holder.
        { op: "set", id: A, parent: "q" },
        { op: "set", id: B, parent: "nowhere" },
      ],
      ids,
    );
    expect(skipped).toEqual([
      { index: 4, reason: "invalid" },
      { index: 8, reason: "invalid" },
      { index: 9, reason: "missing" },
    ]);
    const nodes = byId(doc);
    expect(nodes.has("c5")).toBe(false);
    expect(stored(doc, "r")?.parent).toBe("c4");
    expect(stored(doc, "q")?.parent).toBe(F);
    expect(stored(doc, "f")?.parent).toBeUndefined();
    expect(stored(doc, A)?.parent).toBe(F);
    expect(stored(doc, B)?.parent).toBe(F);
  });

  it("changes a container's settings: rows lay its children out, a rollback puts them back", () => {
    const doc = new Y.Doc();
    const free = parseContainer(null);
    addNode(
      doc,
      { type: "container", x: 0, y: 0, width: 640, height: 480, container: free, text: "Box" },
      "box",
    );
    addNode(
      doc,
      {
        type: "container",
        x: 32,
        y: 64,
        width: 200,
        height: 96,
        parent: "box",
        container: free,
        text: "Ряд 1",
      },
      "r1",
    );
    addNode(
      doc,
      {
        type: "container",
        x: 320,
        y: 256,
        width: 200,
        height: 120,
        parent: "box",
        container: free,
        text: "Ряд 2",
      },
      "r2",
    );
    addNode(
      doc,
      { type: "rect", x: 336, y: 304, width: 96, height: 48, parent: "r2", text: "x" },
      "x",
    );
    const before = readNodes(doc);
    const { records } = writeEdits(
      doc,
      [{ op: "set", id: "box", container: { layout: "rows", zone: "internal" } }],
      {},
    );
    const nodes = byId(doc);
    expect(nodes.get("box")).toMatchObject({
      container: { layout: "rows", zone: "internal", ownColor: false },
    });
    // Lanes edge to edge under the title band in their order, the last taking the rest;
    // the block goes with its row.
    expect(nodes.get("r1")).toMatchObject({ x: 0, y: 32, width: 640, height: 96 });
    expect(nodes.get("r2")).toMatchObject({ x: 0, y: 128, width: 640 });
    expect(nodes.get("x")).toMatchObject({ x: 336 - 320, y: 304 - 128 });
    // The rows' moves are the edit's: rolled back with it.
    expect(rollbackEdits(doc, records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
  });

  it("rolls back a row it added and the growth of the rows' container", () => {
    const doc = new Y.Doc();
    addNode(
      doc,
      {
        type: "container",
        x: 0,
        y: 0,
        width: 640,
        height: 296,
        container: parseContainer({ layout: "rows" }),
        text: "Ряды",
      },
      "rows",
    );
    addNode(
      doc,
      {
        type: "container",
        x: 0,
        y: 32,
        width: 640,
        height: 264,
        parent: "rows",
        container: parseContainer(null),
        text: "Ряд 1",
      },
      "row1",
    );
    const before = readNodes(doc);
    const { records } = writeEdits(
      doc,
      [
        {
          op: "add",
          key: "n",
          type: "container",
          x: 0,
          y: 400,
          width: 200,
          height: 96,
          parent: "rows",
          text: "Ряд 2",
        },
      ],
      { n: "row2" },
    );
    // Under the first row, the last one taking the rest (at least 56): the
    // rows' container grows by it.
    expect(byId(doc).get("row2")).toMatchObject({ y: 32 + 264, height: 56 });
    expect(byId(doc).get("rows")).toMatchObject({ height: 32 + 264 + 56 });
    expect(rollbackEdits(doc, records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
  });
});

describe("«В контейнер»", () => {
  const wrap: AgentEdit = {
    op: "wrap",
    key: "w",
    ids: ["aaaaaaaa", "bbbbbbbb"],
    text: "Backend",
    container: { zone: "internal" },
  };

  it("puts blocks of one level into a new container under the first of them", () => {
    const doc = sheet();
    const before = readNodes(doc);
    const beforeOrder = order(doc);
    const { records, skipped, touched } = writeEdits(doc, [wrap], { w: "w-id" });
    expect(skipped).toEqual([]);
    const container = byId(doc).get("w-id");
    if (container?.type !== "container") throw new Error("no container");
    expect(container).toMatchObject({ parent: F, text: "Backend", x: 48, y: 48 });
    expect(container.container?.zone).toBe("internal");
    expect(container.x + container.width).toBeGreaterThanOrEqual(480 + 16);
    expect(stored(doc, A)?.parent).toBe("w-id");
    expect(stored(doc, B)?.parent).toBe("w-id");
    expect(order(doc)).toEqual([F, "w-id", A, B]);
    expect(touched).toEqual(expect.arrayContaining(["w-id", A, B]));
    // Rolled back: the blocks back in the frame, the container gone.
    expect(rollbackEdits(doc, records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
    expect(order(doc)).toEqual(beforeOrder);
    // Applied again (new ids): the same.
    expect(writeEdits(doc, [wrap], { w: "w-2" }).skipped).toEqual([]);
    expect(stored(doc, A)?.parent).toBe("w-2");
  });

  it("cannot wrap elements of different levels", () => {
    const doc = sheet();
    addNode(doc, { type: "rect", x: 1200, y: 0, width: 96, height: 48, text: "Loose" }, "loose");
    const result = writeEdits(doc, [{ ...wrap, ids: [A, "loose"] }], { w: "w-id" });
    expect(result.skipped).toEqual([{ index: 0, reason: "invalid" }]);
    expect(byId(doc).has("w-id")).toBe(false);
  });

  it("leaves a container someone renamed since, putting the blocks back", () => {
    const doc = sheet();
    const { records } = writeEdits(doc, [wrap], { w: "w-id" });
    updateNodeText(doc, "w-id", "Мой контейнер");
    const result = rollbackEdits(doc, records);
    expect(result.conflicts).toMatchObject([{ id: "w-id", reason: "changed" }]);
    expect(stored(doc, A)?.parent).toBe(F);
    expect(byId(doc).get("w-id")?.text).toBe("Мой контейнер");
  });
});

describe("bundles", () => {
  const H = "11111111-0000-4000-8000-00000000000a";
  // A hub with three links: two out, one in.
  function hub() {
    const doc = new Y.Doc();
    const block = (id: string, x: number, y: number, text: string) =>
      addNode(doc, { type: "rect", x, y, width: 128, height: 64, text }, id);
    block(H, 0, 0, "Hub");
    block("p", 400, -200, "P");
    block("q", 400, 0, "Q");
    block("r", 400, 200, "R");
    const line = (id: string, from: string, to: string) =>
      addNode(
        doc,
        {
          type: "line",
          x1: 0,
          y1: 0,
          x2: 0,
          y2: 0,
          startBinding: { nodeId: from, side: null },
          endBinding: { nodeId: to, side: null },
        },
        id,
      );
    line("l1", H, "p");
    line("l2", H, "q");
    line("l3", "r", H);
    return doc;
  }
  const bundleOf = (doc: Y.Doc, id: string) => stored(doc, id)?.bundle;

  it("gathers a block's links as metro lanes and takes the bundle apart, each rolled back", () => {
    const doc = hub();
    const before = readNodes(doc);
    const gathered = writeEdits(doc, [{ op: "bundle", block: "11111111", mode: "metro" }], {});
    expect(gathered.skipped).toEqual([]);
    expect(["l1", "l2", "l3"].map((id) => bundleOf(doc, id))).toEqual([H, H, H]);
    expect(stored(doc, H)?.bundle).toMatchObject({ mode: "metro", elbow: "rounded" });
    expect(gathered.touched).toEqual(expect.arrayContaining([H, "l1", "l2", "l3"]));
    const apart = writeEdits(doc, [{ op: "bundle", block: H, mode: "none" }], {});
    expect(["l1", "l2", "l3"].map((id) => bundleOf(doc, id))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(stored(doc, H)?.bundle).toBeUndefined();
    expect(rollbackEdits(doc, apart.records).conflicts).toEqual([]);
    expect(bundleOf(doc, "l3")).toBe(H);
    expect(rollbackEdits(doc, gathered.records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
  });

  it("gathers the links named only, and refuses what is not a link of the block", () => {
    const doc = hub();
    const ok = writeEdits(doc, [{ op: "bundle", block: H, links: ["l1", "l2"] }], {});
    expect(ok.skipped).toEqual([]);
    expect(["l1", "l2", "l3"].map((id) => bundleOf(doc, id))).toEqual([H, H, undefined]);
    addNode(doc, { type: "rect", x: 900, y: 0, width: 96, height: 48 }, "far");
    expect(writeEdits(doc, [{ op: "bundle", block: "far", links: ["l3"] }], {}).skipped).toEqual([
      { index: 0, reason: "invalid" },
    ]);
    // One link alone is no bundle.
    expect(writeEdits(hub(), [{ op: "bundle", block: H, links: ["l1"] }], {}).skipped).toEqual([
      { index: 0, reason: "invalid" },
    ]);
  });

  it("lets a line join a bundle or leave it; one left alone takes the bundle apart", () => {
    const doc = hub();
    gatherBundle(doc, H, ["l1", "l2"], NEW_BUNDLE);
    const before = readNodes(doc);
    const joined = writeEdits(doc, [{ op: "set", id: "l3", bundle: H }], {});
    expect(bundleOf(doc, "l3")).toBe(H);
    expect(rollbackEdits(doc, joined.records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
    const left = writeEdits(doc, [{ op: "set", id: "l1", bundle: null }], {});
    expect([bundleOf(doc, "l1"), bundleOf(doc, "l2"), stored(doc, H)?.bundle]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(rollbackEdits(doc, left.records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
    // Only a bundle there already takes a line.
    expect(writeEdits(hub(), [{ op: "set", id: "l3", bundle: H }], {}).skipped).toEqual([
      { index: 0, reason: "invalid" },
    ]);
  });

  it("leaves a new link out of the block's bundle (only a set or a bundle op puts it in)", () => {
    const doc = hub();
    gatherBundle(doc, H, ["l1", "l2"], NEW_BUNDLE);
    addNode(doc, { type: "rect", x: 400, y: 400, width: 128, height: 64, text: "S" }, "s");
    writeEdits(doc, [{ op: "connect", key: "n", from: H, to: "s" }], { n: "l4" });
    expect(bundleOf(doc, "l4")).toBeUndefined();
    expect(bundleOf(doc, "l1")).toBe(H);
  });

  it("deletes a link with its bundle tidied, and the rollback brings the bundle back", () => {
    const doc = hub();
    gatherBundle(doc, H, ["l1", "l2"], { ...NEW_BUNDLE, mode: "metro" });
    const before = readNodes(doc);
    const { records } = writeEdits(doc, [{ op: "delete", id: "l1" }], {});
    expect(bundleOf(doc, "l2")).toBeUndefined();
    expect(stored(doc, H)?.bundle).toBeUndefined();
    expect(rollbackEdits(doc, records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
  });

  it("keeps a bundle's view someone changed since, and gathers again when applied again", () => {
    const doc = hub();
    const edits: AgentEdit[] = [{ op: "bundle", block: H, mode: "metro" }];
    const { records } = writeEdits(doc, edits, {});
    // Someone switches it to a bus meanwhile.
    writeNodeFields(doc, H, { bundle: { ...NEW_BUNDLE, mode: "bus" } });
    const result = rollbackEdits(doc, records);
    expect(result.conflicts).toMatchObject([{ id: H, reason: "changed" }]);
    // The links are out of it; the block keeps what they set.
    expect(["l1", "l2", "l3"].map((id) => bundleOf(doc, id))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(stored(doc, H)?.bundle).toMatchObject({ mode: "bus" });
    // «Применить снова»: gathered again, its settings kept, the mode given.
    expect(writeEdits(doc, edits, {}).skipped).toEqual([]);
    expect(["l1", "l2", "l3"].map((id) => bundleOf(doc, id))).toEqual([H, H, H]);
    expect(stored(doc, H)?.bundle).toMatchObject({ mode: "metro" });
  });
});

describe("frames growing with what is put in them", () => {
  it("grows the answer's own frame, rolled back with the edit", () => {
    const doc = sheet();
    const ids = { f: "own", n: "n" };
    const made = writeEdits(
      doc,
      [
        {
          op: "add",
          key: "f",
          type: "frame",
          text: "Новый",
          x: 1200,
          y: 0,
          width: 320,
          height: 240,
        },
      ],
      ids,
    );
    const before = readNodes(doc);
    const put = writeEdits(
      doc,
      [
        {
          op: "add",
          key: "n",
          type: "rect",
          x: 1408,
          y: 160,
          width: 160,
          height: 96,
          parent: "f",
          text: "Wide",
        },
      ],
      ids,
    );
    expect(byId(doc).get("own")).toMatchObject({ width: 1408 + 160 + 32 - 1200, height: 288 });
    expect(rollbackEdits(doc, put.records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
    expect(made.skipped).toEqual([]);
  });

  it("leaves a user's frame as it is when a block moves, and a sheet of a format when a diagram grows", () => {
    const doc = sheet();
    writeEdits(doc, [{ op: "set", id: A, x: 880 }], {});
    expect(byId(doc).get(F)).toMatchObject({ width: 960, height: 640 });
    addNode(
      doc,
      {
        type: "frame",
        x: 0,
        y: 1000,
        width: 794,
        height: 1123,
        format: "a4",
        orientation: "portrait",
        text: "A4",
      },
      "a4",
    );
    addNode(
      doc,
      {
        type: "mindmap",
        x: 600,
        y: 1900,
        width: 160,
        height: 64,
        parent: "a4",
        mindmap: { root: { id: "root", text: "Цели", children: [] } },
      },
      "map",
    );
    writeEdits(
      doc,
      [
        {
          op: "set",
          id: "map",
          outline: "# Цели\n- Очень длинная первая ветка\n- Вторая\n- Третья",
        },
      ],
      {},
    );
    expect(byId(doc).get("a4")).toMatchObject({ width: 794, height: 1123 });
  });
});

describe("data models from text", () => {
  const ddl = [
    "CREATE TABLE users (id bigint PRIMARY KEY, name text);",
    "CREATE TABLE orders (id bigint PRIMARY KEY, user_id bigint REFERENCES users (id));",
  ].join("\n");

  it("rewrites a model from Mermaid keeping its tables' and columns' ids by name", () => {
    const doc = new Y.Doc();
    writeEdits(
      doc,
      [{ op: "add", key: "m", type: "datamodel", x: 32, y: 48, width: 16, height: 16, ddl }],
      { m: "model" },
    );
    const was = byId(doc).get("model");
    if (was?.type !== "datamodel" || !was.er) throw new Error("no model");
    const { records, skipped } = writeEdits(
      doc,
      [
        {
          op: "set",
          id: "model",
          mermaid: [
            "erDiagram",
            "  users {",
            "    bigint id PK",
            "    text name",
            "    text email",
            "  }",
            "  orders {",
            "    bigint id PK",
            "    bigint user_id FK",
            "  }",
            "  tags {",
            "    int id PK",
            "  }",
            "  orders }o--|| users : places",
            "  orders }o--o{ tags : tagged",
          ].join("\n"),
        },
      ],
      {},
    );
    expect(skipped).toEqual([]);
    const now = byId(doc).get("model");
    if (now?.type !== "datamodel" || !now.er) throw new Error("no model");
    const table = (er: typeof now.er, name: string) =>
      er?.tables.find((t) => t.table.name === name);
    expect(table(now.er, "users")?.id).toBe(table(was.er, "users")?.id);
    expect(table(now.er, "orders")?.id).toBe(table(was.er, "orders")?.id);
    const column = (er: typeof now.er, name: string) =>
      table(er, "users")?.table.columns.find((c) => c.name === name)?.id;
    expect(column(now.er, "name")).toBe(column(was.er, "name"));
    expect(table(now.er, "tags")).toBeDefined();
    expect(now.er.relations.some((r) => r.cardinality === "n:n")).toBe(true);
    expect(rollbackEdits(doc, records).conflicts).toEqual([]);
    expect(byId(doc).get("model")).toEqual(was);
  });

  it("keeps what keys cannot say when the SQL the agent saw is written back", () => {
    const doc = new Y.Doc();
    writeEdits(
      doc,
      [{ op: "add", key: "m", type: "datamodel", x: 32, y: 48, width: 16, height: 16, ddl }],
      { m: "model" },
    );
    const model = byId(doc).get("model");
    if (model?.type !== "datamodel" || !model.er) throw new Error("no model");
    const [users, orders] = model.er.tables;
    if (!users || !orders) throw new Error("no tables");
    // A many-to-many relation between whole tables, as a person drew it.
    writeNodeFields(doc, "model", {
      er: {
        ...model.er,
        relations: [
          ...model.er.relations,
          { id: "nn", from: { table: orders.id }, to: { table: users.id }, cardinality: "n:n" },
        ],
      },
    });
    const seen = toErDdl(parseEr(stored(doc, "model")?.er)).text;
    expect(seen).toContain("-- Связь: orders n:n users");
    writeEdits(
      doc,
      [{ op: "set", id: "model", ddl: `${seen}\nCREATE TABLE extra (id int PRIMARY KEY);` }],
      {},
    );
    const after = byId(doc).get("model");
    if (after?.type !== "datamodel" || !after.er) throw new Error("no model");
    expect(after.er.tables.map((t) => t.table.name)).toEqual(["users", "orders", "extra"]);
    expect(after.er.relations.find((r) => r.id === "nn")).toMatchObject({ cardinality: "n:n" });
  });
});
