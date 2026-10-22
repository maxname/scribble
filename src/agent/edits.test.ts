import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { parseContainer } from "@/canvas/container";
import {
  addNode,
  readNodes,
  updateNode,
  updateNodeRich,
  updateNodeText,
  writeNodeFields,
} from "@/canvas/doc";
import { layoutMindmap } from "@/canvas/mindmap";
import {
  agentEditSchema,
  describeProposal,
  type Proposal,
  resolver,
  rollbackEdits,
  rollbackNote,
  withDependentEdits,
  writeEdits,
  writeProposal,
} from "./edits";
import { resultFrameId } from "./result-frame";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const F = "ffffffff-0000-4000-8000-000000000003";
const L = "cccccccc-0000-4000-8000-000000000004";

function page() {
  const doc = new Y.Doc();
  addNode(doc, { type: "frame", x: 0, y: 0, width: 800, height: 400, text: "DEV" }, F);
  addNode(doc, { type: "rect", x: 32, y: 32, width: 160, height: 64, parent: F, text: "Nginx" }, A);
  addNode(doc, { type: "rect", x: 320, y: 32, width: 160, height: 64, parent: F, text: "API" }, B);
  addNode(
    doc,
    {
      type: "line",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      startBinding: { nodeId: A, side: null },
      endBinding: { nodeId: B, side: null },
      style: { strokeColor: "#123456", routing: "orthogonal" },
    },
    L,
  );
  return doc;
}

const byId = (doc: Y.Doc) => new Map(readNodes(doc).map((node) => [node.id, node]));

describe("resolver", () => {
  it("resolves keys, ids and unique prefixes", () => {
    const resolve = resolver([{ id: A }, { id: B }, { id: "aaaaaaab-x" }], { n1: "new" });
    expect(resolve("n1")).toBe("new");
    expect(resolve(B)).toBe(B);
    expect(resolve("bbbbbbbb")).toBe(B);
    expect(resolve("aaaaaaa")).toBeNull(); // two ids start with it
    expect(resolve("bbb")).toBeNull(); // too short to trust
  });
});

describe("writeProposal", () => {
  it("changes labels, styles and boxes (snapped to the grid)", () => {
    const doc = page();
    const touched = writeProposal(doc, {
      edits: [
        { op: "set", id: "cccccccc", text: "HTTPS" },
        {
          op: "set",
          id: A,
          style: { fillColor: "#fdebdd", fillStyle: "solid" },
          x: 37,
          width: 170,
        },
        { op: "set", id: "ffffffff", text: "PROD\ncontour" },
      ],
      ids: {},
      skipped: 0,
    });
    const nodes = byId(doc);
    expect(nodes.get(L)?.text).toBe("HTTPS");
    expect(nodes.get(A)).toMatchObject({ x: 32, width: 176, style: { fillColor: "#fdebdd" } });
    expect(nodes.get(F)?.text).toBe("PROD contour");
    expect(touched).toEqual([L, A, F]);
  });

  it("replaces formatted text with the new plain words", () => {
    const doc = page();
    updateNodeRich(doc, A, [{ runs: [{ text: "Nginx", b: true }] }], "Nginx");
    writeProposal(doc, { edits: [{ op: "set", id: A, text: "Ingress" }], ids: {}, skipped: 0 });
    expect(byId(doc).get(A)).toMatchObject({ text: "Ingress" });
    expect(byId(doc).get(A)?.rich).toBeUndefined();
  });

  it("adds blocks into frames and connects them with lines like the page's", () => {
    const doc = page();
    const proposal: Proposal = {
      edits: [
        {
          op: "add",
          key: "db",
          type: "shape",
          kind: "database",
          text: "БД",
          x: 320,
          y: 160,
          width: 160,
          height: 64,
          parent: "ffffffff",
        },
        { op: "connect", key: "l", from: "bbbbbbbb", to: "db", text: "SQL" },
        { op: "add", key: "odd", type: "shape", kind: "nope", x: 0, y: 0, width: 16, height: 16 },
      ],
      ids: { db: "new-db", l: "new-line", odd: "new-odd" },
      skipped: 0,
    };
    expect(writeProposal(doc, proposal)).toEqual(["new-db", "new-line", "new-odd"]);
    const nodes = byId(doc);
    expect(nodes.get("new-db")).toMatchObject({ type: "shape", kind: "database", parent: F });
    expect(nodes.get("new-line")).toMatchObject({
      type: "line",
      text: "SQL",
      startBinding: { nodeId: B },
      endBinding: { nodeId: "new-db" },
      style: { strokeColor: "#123456", routing: "orthogonal" },
    });
    // An unknown kind is a plain block.
    expect(nodes.get("new-odd")?.type).toBe("rect");
  });

  it("deletes frames with their content and blocks with their lines", () => {
    const doc = page();
    writeProposal(doc, { edits: [{ op: "delete", id: "aaaaaaaa" }], ids: {}, skipped: 0 });
    expect([...byId(doc).keys()]).toEqual([F, B]);
    writeProposal(doc, { edits: [{ op: "delete", id: F }], ids: {}, skipped: 0 });
    expect(readNodes(doc)).toEqual([]);
  });

  it("changes and connects elements added earlier in the same block", () => {
    const doc = new Y.Doc();
    const result = writeEdits(
      doc,
      [
        { op: "add", key: "new", type: "rect", x: 0, y: 0, width: 100, height: 100, text: "First" },
        { op: "set", id: "new", text: "Updated" },
        { op: "add", key: "two", type: "rect", x: 200, y: 0, width: 100, height: 100 },
        { op: "connect", key: "l", from: "new", to: "two" },
      ],
      { new: "new-id", two: "two-id", l: "line-id" },
    );
    expect(byId(doc).get("new-id")?.text).toBe("Updated");
    expect(byId(doc).get("line-id")).toMatchObject({ endBinding: { nodeId: "two-id" } });
    expect(result.skipped).toEqual([]);
    expect(result.records.map((record) => record.index)).toEqual([0, 1, 2, 3]);
  });

  it("tells which edits it skipped and why; records number the applied ones", () => {
    const doc = page();
    const result = writeEdits(
      doc,
      [
        { op: "set", id: "deadbeef", text: "?" },
        { op: "set", id: A, text: "Nginx 2" },
        { op: "connect", from: A, to: A },
        { op: "delete", id: B },
        { op: "set", id: B, text: "API 2" },
      ],
      {},
      {},
      5,
    );
    expect(result.skipped).toEqual([
      { index: 0, reason: "missing" },
      { index: 2, reason: "invalid" },
      { index: 4, reason: "missing" },
    ]);
    expect(result.records.map((record) => record.index)).toEqual([5, 6]);
  });

  it("skips edits whose elements are gone, in one undoable transaction", () => {
    const doc = page();
    const undo = new Y.UndoManager([doc.getMap("nodes"), doc.getArray("order")]);
    const touched = writeProposal(doc, {
      edits: [
        { op: "set", id: "deadbeef", text: "?" },
        { op: "connect", from: A, to: "deadbeef" },
        { op: "set", id: A, text: "Nginx 2" },
        { op: "add", key: "n", type: "rect", x: 0, y: 0, width: 64, height: 64 },
      ],
      ids: { n: "new" },
      skipped: 0,
    });
    expect(touched).toEqual([A, "new"]);
    undo.undo();
    expect(byId(doc).get(A)?.text).toBe("Nginx");
    expect(byId(doc).has("new")).toBe(false);
  });
});

describe("describeProposal", () => {
  it("names what changes where", () => {
    const doc = page();
    const rows = describeProposal(readNodes(doc), {
      edits: [
        { op: "set", id: "cccccccc", text: "HTTPS" },
        { op: "set", id: A, style: { fillColor: "#ffffff", strokeColor: "#000000" } },
        { op: "add", key: "db", type: "frame", text: "PROD", x: 0, y: 0, width: 64, height: 64 },
        { op: "connect", from: "db", to: B },
        { op: "delete", id: B },
      ],
      ids: { db: "new-db" },
      skipped: 0,
    });
    expect(rows).toEqual([
      { op: "set", name: "Nginx → API", detail: "«HTTPS»" },
      { op: "set", name: "Nginx", detail: "заливка, граница" },
      { op: "add", name: "PROD", detail: "фрейм" },
      { op: "connect", name: "PROD → API", detail: "связь" },
      { op: "delete", name: "API", detail: "удалить" },
    ]);
  });
});

describe("rollbackEdits", () => {
  it("lays out a row the agent adds, and rolls it back as laid out", () => {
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
    const { records, skipped } = writeEdits(
      doc,
      [
        {
          op: "add",
          key: "n",
          type: "container",
          x: 100,
          y: 400,
          width: 200,
          height: 96,
          parent: "rows",
          text: "Ряд 2",
        },
      ],
      { n: "row2" },
    );
    expect(skipped).toEqual([]);
    // Written where the rows put it, under the first one.
    expect(byId(doc).get("row2")).toMatchObject({ x: 0, width: 640, y: 32 + 264 });
    const result = rollbackEdits(doc, records);
    expect(result.conflicts).toEqual([]);
    expect(byId(doc).has("row2")).toBe(false);
  });

  it("undoes chosen edits only, restoring deleted elements in place", () => {
    const doc = page();
    const before = readNodes(doc);
    const { records } = writeEdits(
      doc,
      [
        { op: "set", id: A, text: "Ingress", style: { fillColor: "#e6eefb" } },
        { op: "add", key: "n", type: "rect", x: 0, y: 480, width: 64, height: 64, text: "New" },
        { op: "delete", id: B },
      ],
      { n: "new" },
    );
    expect(records.map((record) => record.index)).toEqual([0, 1, 2]);
    // B went with its line.
    expect(byId(doc).has(L)).toBe(false);
    rollbackEdits(
      doc,
      records.filter((record) => record.index !== 1),
    );
    expect(byId(doc).get("new")?.text).toBe("New");
    const after = readNodes(doc).filter((node) => node.id !== "new");
    expect(after).toEqual(before);
    rollbackEdits(
      doc,
      records.filter((record) => record.index === 1),
    );
    expect(byId(doc).has("new")).toBe(false);
  });

  it("restores only what the edit changed, keeping later changes to other fields", () => {
    const doc = new Y.Doc();
    addNode(doc, { type: "rect", x: 0, y: 0, width: 100, height: 100, text: "Original" }, "block");
    const { records } = writeEdits(doc, [{ op: "set", id: "block", text: "Agent" }], {});
    updateNode(doc, "block", { x: 800 });
    const result = rollbackEdits(doc, records);
    expect(readNodes(doc)[0]).toMatchObject({ text: "Original", x: 800 });
    expect(result).toEqual({ reverted: [0], conflicts: [], left: [] });
  });

  it("keeps a field changed again since and reports it", () => {
    const doc = page();
    const { records } = writeEdits(
      doc,
      [{ op: "set", id: A, text: "Ingress", style: { fillColor: "#e6eefb" } }],
      {},
    );
    updateNodeText(doc, A, "Ingress 2");
    const result = rollbackEdits(doc, records);
    // The fill goes back, the words someone wrote since stay.
    expect(byId(doc).get(A)).toMatchObject({ text: "Ingress 2", style: { fillColor: "paper" } });
    expect(result.reverted).toEqual([]);
    expect(result.conflicts).toEqual([{ index: 0, id: A, name: "Ingress 2", reason: "changed" }]);
    // What is left can be tried again once that change is undone.
    updateNodeText(doc, A, "Ingress");
    expect(rollbackEdits(doc, result.left).reverted).toEqual([0]);
    expect(byId(doc).get(A)?.text).toBe("Nginx");
  });

  it("keeps a new block that something was attached to since", () => {
    const doc = page();
    const { records } = writeEdits(
      doc,
      [{ op: "add", key: "n", type: "rect", x: 0, y: 480, width: 64, height: 64, text: "БД" }],
      { n: "new" },
    );
    addNode(doc, {
      type: "line",
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      startBinding: { nodeId: A, side: null },
      endBinding: { nodeId: "new", side: null },
    });
    const result = rollbackEdits(doc, records);
    expect(byId(doc).has("new")).toBe(true);
    expect(result.conflicts).toEqual([{ index: 0, id: "new", name: "БД", reason: "used" }]);
    expect(result.left).toEqual(records);
  });

  it("keeps a new block a reference copy refers to since, naming the copy", () => {
    const doc = new Y.Doc();
    const { records } = writeEdits(
      doc,
      [{ op: "add", key: "s", type: "rect", x: 0, y: 0, width: 96, height: 96, text: "Source" }],
      { s: "source-id" },
    );
    // «Дублировать как ссылку».
    addNode(
      doc,
      { type: "rect", x: 192, y: 0, width: 96, height: 96, ref: "source-id", text: "Source" },
      "copy",
    );
    const result = rollbackEdits(doc, records);
    expect(byId(doc).has("source-id")).toBe(true);
    expect(result.conflicts).toEqual([
      { index: 0, id: "source-id", name: "Source", reason: "used", by: "ссылка «Source»" },
    ]);
    expect(result.left).toEqual(records);
    // Once the copy is made local («Отвязать»), the block goes.
    writeNodeFields(doc, "copy", { ref: null });
    expect(rollbackEdits(doc, result.left).reverted).toEqual([0]);
    expect(byId(doc).has("source-id")).toBe(false);
  });

  it("keeps a new block or frame a participant or a link to a sheet uses since", () => {
    const doc = new Y.Doc();
    const { records } = writeEdits(
      doc,
      [
        { op: "add", key: "b", type: "rect", x: 0, y: 0, width: 96, height: 96, text: "Bank" },
        { op: "add", key: "f", type: "frame", x: 0, y: 160, width: 400, height: 200, text: "PROD" },
      ],
      { b: "bank-id", f: "frame-id" },
    );
    addNode(
      doc,
      {
        type: "sequence",
        x: 600,
        y: 0,
        width: 400,
        height: 300,
        sequence: {
          participants: [{ id: "p1", name: "Банк", kind: "service", tone: "blue", ref: "bank-id" }],
          items: [],
        },
      },
      "seq",
    );
    addNode(
      doc,
      {
        type: "rect",
        x: 600,
        y: 400,
        width: 96,
        height: 96,
        text: "Кнопка",
        link: { page: "page-id", frame: "frame-id" },
      },
      "button",
    );
    const result = rollbackEdits(doc, records);
    expect(byId(doc).has("bank-id")).toBe(true);
    expect(byId(doc).has("frame-id")).toBe(true);
    expect(result.reverted).toEqual([]);
    expect(result.conflicts).toEqual([
      { index: 1, id: "frame-id", name: "PROD", reason: "used", by: "ссылка на лист из «Кнопка»" },
      { index: 0, id: "bank-id", name: "Bank", reason: "used", by: "участник «Банк»" },
    ]);
  });

  it("keeps a new block changed since", () => {
    const doc = page();
    const { records } = writeEdits(
      doc,
      [{ op: "add", key: "n", type: "rect", x: 0, y: 480, width: 64, height: 64, text: "БД" }],
      { n: "new" },
    );
    updateNode(doc, "new", { x: 160 });
    expect(rollbackEdits(doc, records).conflicts).toMatchObject([{ reason: "changed" }]);
    expect(byId(doc).has("new")).toBe(true);
  });

  it("brings back a deleted frame with its content in their places", () => {
    const doc = page();
    const before = readNodes(doc);
    const { records } = writeEdits(doc, [{ op: "delete", id: F }], {});
    expect(readNodes(doc)).toEqual([]);
    expect(rollbackEdits(doc, records)).toEqual({ reverted: [0], conflicts: [], left: [] });
    expect(readNodes(doc)).toEqual(before);
  });

  it("rolls back a whole answer: a line to a new block goes before the block", () => {
    const doc = page();
    const before = readNodes(doc);
    const { records } = writeEdits(
      doc,
      [
        { op: "add", key: "f", type: "frame", x: 0, y: 480, width: 400, height: 200 },
        { op: "add", key: "n", type: "rect", x: 32, y: 512, width: 64, height: 64, parent: "f" },
        { op: "connect", from: A, to: "n" },
        { op: "set", id: B, parent: "f" },
      ],
      { f: "frame", n: "new" },
    );
    expect(rollbackEdits(doc, records).reverted).toEqual([3, 2, 1, 0]);
    expect(readNodes(doc)).toEqual(before);
  });
});

describe("withDependentEdits", () => {
  it("takes the edits that hang on what the picked ones made", () => {
    const doc = page();
    const { records } = writeEdits(
      doc,
      [
        { op: "add", key: "f", type: "frame", x: 0, y: 480, width: 400, height: 200 },
        { op: "add", key: "n", type: "rect", x: 32, y: 512, width: 64, height: 64, parent: "f" },
        { op: "connect", from: A, to: "n" },
        { op: "set", id: B, text: "API 2" },
        { op: "set", id: A, parent: "f" },
      ],
      { f: "frame", n: "new" },
    );
    expect(withDependentEdits(records, [1])).toEqual([1, 2]);
    expect(withDependentEdits(records, [0])).toEqual([0, 1, 2, 4]);
    expect(withDependentEdits(records, [3])).toEqual([3]);
  });
});

describe("rollbackNote", () => {
  it("says what was left and why", () => {
    expect(rollbackNote({ tried: 6, reverted: 6, conflicts: [] })).toBeNull();
    expect(
      rollbackNote({ tried: 6, reverted: 5, conflicts: [{ name: "Nginx", reason: "changed" }] }),
    ).toBe("Откатил 5 из 6 · «Nginx» не тронул: его изменили после ответа");
    expect(
      rollbackNote({
        tried: 4,
        reverted: 1,
        conflicts: [
          { name: "Nginx", reason: "changed" },
          { name: "API", reason: "changed" },
          { name: "БД", reason: "used" },
        ],
      }),
    ).toBe(
      "Откатил 1 из 4 · «Nginx», «API» не тронул: их изменили после ответа · «БД» оставил: к нему привязали другие элементы",
    );
    // Who uses it, when something refers to it.
    expect(
      rollbackNote({
        tried: 2,
        reverted: 0,
        conflicts: [
          { name: "Source", reason: "used", by: "ссылка «Source»" },
          { name: "БД", reason: "used" },
        ],
      }),
    ).toBe(
      "Откатил 0 из 2 · «Source», «БД» оставил: их используют ссылка «Source» и другие элементы",
    );
    expect(
      rollbackNote({
        tried: 1,
        reverted: 0,
        conflicts: [{ name: "PROD", reason: "used", by: "ссылка на лист из «Кнопка»" }],
      }),
    ).toBe("Откатил 0 из 1 · «PROD» оставил: его использует ссылка на лист из «Кнопка»");
  });
});

describe("stickers", () => {
  it("leaves the agent's note on top of the diagram, attached to the element it is about", () => {
    const doc = page();
    writeEdits(
      doc,
      [
        {
          op: "add",
          key: "s",
          type: "sticker",
          text: "Подписать линии?",
          color: "pink",
          attach: A.slice(0, 8),
          x: 400,
          y: 0,
          width: 208,
          height: 176,
        },
      ],
      { s: "note" },
    );
    const note = byId(doc).get("note");
    expect(note?.type).toBe("sticker");
    expect(note?.type === "sticker" && note.note).toMatchObject({
      color: "pink",
      agent: true,
      attached: A,
    });
  });
});

describe("texts", () => {
  it("adds words alone in a frame, 14 px from the top-left, whatever style it was given", () => {
    const doc = page();
    const { skipped } = writeEdits(
      doc,
      [
        agentEditSchema.parse({
          op: "add",
          key: "t",
          type: "text",
          text: "Схема DEV",
          parent: F.slice(0, 8),
          x: 32,
          y: 160,
          width: 320,
          height: 24,
          style: { bold: true, fillStyle: "solid", strokeColor: "#ff0000" },
        }),
      ],
      { t: "text-id" },
    );
    expect(skipped).toEqual([]);
    const text = byId(doc).get("text-id");
    expect(text).toMatchObject({ type: "text", parent: F, text: "Схема DEV", width: 320 });
    expect(text?.style).toMatchObject({
      fontSize: 14,
      textAlign: "left",
      verticalAlign: "top",
      bold: true,
      fillStyle: "none",
      strokeStyle: "none",
    });
  });

  it("never joins a text by a line", () => {
    const doc = page();
    writeEdits(
      doc,
      [
        {
          op: "add",
          key: "t",
          type: "text",
          text: "Примечание",
          x: 0,
          y: 200,
          width: 96,
          height: 16,
        },
        { op: "connect", key: "l", from: "t", to: A },
      ],
      { t: "text-id", l: "line-id" },
    );
    expect(byId(doc).has("text-id")).toBe(true);
    expect(byId(doc).has("line-id")).toBe(false);
  });
});

describe("diagrams from text", () => {
  it("adds a sequence diagram on a new frame from Mermaid, its participants linked to blocks", () => {
    const doc = page();
    const ids = { f2: "f2-id", q: "q-id" };
    writeEdits(
      doc,
      [
        // An old answer's frame type is dropped: frames are sheets.
        agentEditSchema.parse({
          op: "add",
          key: "f2",
          type: "frame",
          frameType: "sequence",
          text: "Оплата",
          x: 900,
          y: 0,
          width: 800,
          height: 600,
        }),
        {
          op: "add",
          key: "q",
          type: "sequence",
          parent: "f2",
          x: 932,
          y: 48,
          width: 16,
          height: 16,
          mermaid:
            "sequenceDiagram\n  participant Nginx\n  participant Bank\n  Nginx->>Bank: pay\n  Bank-->>Nginx: ok",
        },
      ],
      ids,
    );
    const nodes = readNodes(doc);
    const frame = nodes.find((node) => node.id === "f2-id");
    expect(frame?.type).toBe("frame");
    expect(doc.getMap<Y.Map<unknown>>("nodes").get("f2-id")?.has("frameType")).toBe(false);
    const diagram = nodes.find((node) => node.id === "q-id");
    if (diagram?.type !== "sequence") throw new Error("no diagram");
    expect(diagram.parent).toBe("f2-id");
    expect(diagram.sequence?.items).toHaveLength(2);
    expect(diagram.sequence?.participants.map((p) => p.ref ?? null)).toEqual([A, null]);
    expect(diagram.width).toBeGreaterThan(300);
  });

  it("adds a mind map from its outline and rewrites it", () => {
    const doc = page();
    const ids = { m: "m-id" };
    writeEdits(
      doc,
      [
        {
          op: "add",
          key: "m",
          type: "mindmap",
          x: 0,
          y: 500,
          width: 16,
          height: 16,
          outline: "# Цели\n- Рост\n- Качество",
        },
      ],
      ids,
    );
    writeEdits(
      doc,
      [{ op: "set", id: "m-id", outline: "# Цели\n- Рост\n  - Выручка\n- Качество" }],
      ids,
    );
    const map = readNodes(doc).find((node) => node.id === "m-id");
    if (map?.type !== "mindmap") throw new Error("no map");
    expect(map.mindmap?.root.children.map((c) => c.text)).toEqual(["Рост", "Качество"]);
    expect(map.mindmap?.root.children[0]?.children[0]?.text).toBe("Выручка");
  });

  it("rewrites a diagram keeping the room its box was given", () => {
    const doc = page();
    const root = { id: "r", text: "Цели", children: [] };
    const room = { x: -64, y: 0, width: 2000, height: 1200 };
    const box = { x: 0, y: 500, width: 2000, height: 1200 };
    addNode(doc, { type: "mindmap", ...box, room, mindmap: { root } }, "m-id");
    writeEdits(doc, [{ op: "set", id: "m-id", outline: "# Цели\n- Рост\n- Качество" }], {});
    const map = readNodes(doc).find((node) => node.id === "m-id");
    if (map?.type !== "mindmap" || !map.mindmap) throw new Error("no map");
    const laid = layoutMindmap(map.mindmap, map);
    expect(laid.width).toBeLessThan(2000);
    // The content's corner stays 64 in; the box is the room, bigger than it.
    expect(map).toMatchObject({ x: 0, y: 500, width: 2000, height: 1200, room });
  });
});

describe("agent result frames", () => {
  it("expands an explicitly supplied result frame to the added diagram and rolls the growth back", () => {
    const doc = new Y.Doc();
    writeEdits(
      doc,
      [{ op: "add", key: "f", type: "frame", text: "Result", x: 0, y: 0, width: 160, height: 160 }],
      { f: "frame" },
    );
    const before = readNodes(doc);
    const made = writeEdits(
      doc,
      [
        {
          op: "add",
          key: "s",
          type: "sequence",
          parent: "frame",
          x: 32,
          y: 48,
          width: 16,
          height: 16,
          mermaid: "sequenceDiagram\nparticipant A\nparticipant B\nA->>B: Hello",
        },
      ],
      { s: "diagram" },
    );
    const diagram = byId(doc).get("diagram"),
      frame = byId(doc).get("frame");
    if (!diagram || diagram.type === "line" || frame?.type !== "frame")
      throw new Error("missing result");
    expect(frame.width).toBeGreaterThan(diagram.x + diagram.width);
    expect(frame.height).toBeGreaterThan(diagram.y + diagram.height);
    expect(made.records[0]?.changes).toHaveLength(2);
    expect(rollbackEdits(doc, made.records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
    doc.destroy();
  });
  it("wraps a new diagram beside the existing context and rolls back both as one edit", () => {
    const doc = page();
    const before = readNodes(doc);
    const { records, touched } = writeEdits(
      doc,
      [
        {
          op: "add",
          key: "diagram",
          type: "mindmap",
          x: 32,
          y: 32,
          width: 16,
          height: 16,
          outline: "# Итог\n- Первый\n- Второй",
        },
      ],
      { diagram: "result-map" },
    );
    const diagram = byId(doc).get("result-map");
    if (diagram?.type !== "mindmap" || !diagram.parent) throw new Error("no framed result");
    const frame = byId(doc).get(diagram.parent);
    if (frame?.type !== "frame") throw new Error("no frame");
    // Its id is the diagram's result frame's, unlike the diagram's from the
    // start (the agent sees ids cut to 8 characters); nothing marks it as
    // the agent's in the page.
    expect(frame.id).toBe(resultFrameId("result-map"));
    expect(frame.id.slice(0, 8)).not.toBe("result-m");
    expect(doc.getMap<Y.Map<unknown>>("nodes").get(frame.id)?.has("agentCreated")).toBe(false);
    expect(frame.x >= 864 || frame.y >= 464).toBe(true);
    expect(diagram.x + diagram.width).toBeLessThan(frame.x + frame.width);
    expect(diagram.y + diagram.height).toBeLessThan(frame.y + frame.height);
    expect(touched).toContain(frame.id);
    expect(records).toHaveLength(1);
    expect(records[0]?.changes).toHaveLength(2);
    expect(rollbackEdits(doc, records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
  });

  it("grows an agent frame with its diagram and includes the growth in rollback", () => {
    const doc = new Y.Doc();
    const made = writeEdits(
      doc,
      [
        {
          op: "add",
          key: "diagram",
          type: "mindmap",
          x: 32,
          y: 48,
          width: 16,
          height: 16,
          outline: "# Итог",
        },
      ],
      { diagram: "result-map" },
    );
    const before = readNodes(doc);
    const changed = writeEdits(
      doc,
      [
        {
          op: "set",
          id: "result-map",
          outline: "# Итог\n- Очень длинное название первой ветки\n  - Ещё один узел\n- Вторая",
        },
      ],
      {},
    );
    const diagram = byId(doc).get("result-map");
    if (diagram?.type !== "mindmap" || !diagram.parent) throw new Error("no diagram");
    const frame = byId(doc).get(diagram.parent);
    if (frame?.type !== "frame") throw new Error("no frame");
    expect(diagram.x + diagram.width).toBeLessThan(frame.x + frame.width);
    expect(changed.records[0]?.changes).toHaveLength(2);
    expect(rollbackEdits(doc, changed.records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual(before);
    expect(rollbackEdits(doc, made.records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual([]);
  });

  it("creates a data model from DDL and rejects empty replacements atomically", () => {
    const doc = new Y.Doc();
    const result = writeEdits(
      doc,
      [
        agentEditSchema.parse({
          op: "add",
          key: "er",
          type: "datamodel",
          x: 32,
          y: 48,
          width: 16,
          height: 16,
          ddl: "CREATE TABLE users (id bigint PRIMARY KEY, name text);",
        }),
      ],
      { er: "result-er" },
    );
    expect(result.skipped).toEqual([]);
    expect(byId(doc).get("result-er")).toMatchObject({
      type: "datamodel",
      er: { tables: [{ table: { name: "users" } }] },
    });
    const before = readNodes(doc);
    expect(
      writeEdits(doc, [{ op: "set", id: "result-er", x: 900, text: "Bad", ddl: "bad input" }], {})
        .skipped,
    ).toMatchObject([{ reason: "invalid" }]);
    expect(readNodes(doc)).toEqual(before);
    const changed = writeEdits(
      doc,
      [
        {
          op: "set",
          id: "result-er",
          ddl: "CREATE TABLE accounts (id bigint PRIMARY KEY, name varchar(80));",
        },
      ],
      {},
    );
    const renamed = byId(doc).get("result-er");
    if (renamed?.type !== "datamodel") throw new Error("missing ER");
    const original = before.find((n) => n.id === "result-er");
    if (original?.type !== "datamodel") throw new Error("missing original ER");
    expect(renamed.er?.tables[0]?.id).toBe(original.er?.tables[0]?.id);
    expect(renamed.er?.tables[0]?.table.name).toBe("accounts");
    rollbackEdits(doc, changed.records);
    expect(rollbackEdits(doc, result.records).conflicts).toEqual([]);
    expect(readNodes(doc)).toEqual([]);
  });
});
