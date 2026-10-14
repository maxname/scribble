import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addNode, readNodes, updateNodeRich } from "@/canvas/doc";
import {
  describeProposal,
  type Proposal,
  resolver,
  rollbackEdits,
  writeEdits,
  writeProposal,
} from "./edits";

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

describe("new frame types", () => {
  it("adds a sequence frame from Mermaid, its participants linked to blocks", () => {
    const doc = page();
    const ids = { f2: "f2-id", q: "q-id" };
    writeEdits(
      doc,
      [
        {
          op: "add",
          key: "f2",
          type: "frame",
          frameType: "sequence",
          text: "Оплата",
          x: 900,
          y: 0,
          width: 800,
          height: 600,
        },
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
    expect(frame?.type === "frame" && frame.frameType).toBe("sequence");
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
});
