import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { parseDdl } from "../diagram/ddl";
import { addNode, readNodes, type StyledNode } from "./doc";
import { CanvasEditor } from "./editor";
import { type ErSettings, erFromModel, layoutEr, starterEr } from "./er-diagram";
import { frameTree } from "./frames";
import { History } from "./history";

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("missing ER fixture value");
  return value;
}

// Exercise the real editor's document mutations without mounting Pixi.
function harness(readOnly = false) {
  const doc = new Y.Doc();
  const er = starterEr();
  addNode(doc, { type: "frame", x: 0, y: 0, width: 400, height: 300 }, "frame");
  addNode(
    doc,
    { type: "datamodel", x: 32, y: 48, width: 320, height: 180, scale: 2, parent: "frame", er },
    "er",
  );
  const history = new History(doc, {
    onChange() {},
    getSelection: () => ["er"],
    setSelection() {},
  });
  const editor = Object.create(CanvasEditor.prototype) as {
    nodes: StyledNode[];
    tree: ReturnType<typeof frameTree>;
    doc: Y.Doc;
    history: History;
    options: { readOnly: boolean };
    ready: boolean;
    writeEr(node: StyledNode, er: ErSettings): void;
    fitEr(node: StyledNode): void;
    beginErTableDrag(id: string): void;
    endErTableDrag(): void;
    moveErTable(id: string, x: number, y: number): void;
    removeErTable(id: string): void;
  };
  Object.assign(editor, {
    doc,
    history,
    nodes: readNodes(doc),
    options: { readOnly },
    ready: true,
    selectedIds: ["er"],
    selectedEr: null,
  });
  editor.tree = frameTree(editor.nodes);
  doc.on("update", () => {
    editor.nodes = readNodes(doc);
    editor.tree = frameTree(editor.nodes);
  });
  return {
    doc,
    er,
    editor,
    history,
    node: required(editor.nodes.find((n) => n.id === "er")),
    close() {
      history.destroy();
      doc.destroy();
    },
  };
}

describe("data model editor geometry", () => {
  it("grows the containing frame in the same undo step as a scaled ER edit", () => {
    const h = harness();
    const before = readNodes(h.doc);
    const next = { ...h.er, tables: h.er.tables.map((t) => ({ ...t, x: 600, y: 400 })) };
    h.editor.writeEr(h.node, next);
    const nodes = readNodes(h.doc);
    expect(nodes.find((n) => n.id === "er")).toMatchObject({
      width: layoutEr(next).width * 2,
      height: layoutEr(next).height * 2,
    });
    const frame = required(nodes.find((n) => n.id === "frame"));
    expect(frame).toMatchObject({ width: 1840, height: 1088 });
    expect(h.history.undo()).toBe(true);
    expect(readNodes(h.doc)).toEqual(before);
    h.close();
  });
  it("never fits a read-only document, and defers writable fitting past render", async () => {
    const viewer = harness(true);
    const before = readNodes(viewer.doc);
    viewer.editor.fitEr(viewer.node);
    await Promise.resolve();
    expect(readNodes(viewer.doc)).toEqual(before);
    viewer.close();
    const editor = harness();
    editor.editor.fitEr(editor.node);
    expect(readNodes(editor.doc).find((n) => n.id === "er")).toMatchObject({
      width: 320,
      height: 180,
    });
    await Promise.resolve();
    expect(readNodes(editor.doc).find((n) => n.id === "er")).toMatchObject({
      width: 640,
      height: 360,
    });
    editor.close();
  });
  it("restores both a deleted table and its foreign keys with one undo", () => {
    const h = harness();
    h.editor.writeEr(
      h.node,
      erFromModel(
        parseDdl(
          "CREATE TABLE users (id bigint PRIMARY KEY); CREATE TABLE posts (id bigint PRIMARY KEY, user_id bigint REFERENCES users(id));",
        ).model,
      ),
    );
    const before = readNodes(h.doc);
    const node = before.find((n) => n.id === "er");
    if (node?.type !== "datamodel" || !node.er) throw new Error("missing ER fixture");
    h.editor.removeErTable(required(node.er.tables[0]).id);
    expect(readNodes(h.doc).find((n) => n.id === "er")).toMatchObject({ er: { relations: [] } });
    h.history.undo();
    expect(readNodes(h.doc)).toEqual(before);
    h.close();
  });
  it("keeps successive drags separate even when they happen within a second", () => {
    const h = harness();
    const table = required(h.er.tables[0]).id;
    h.editor.beginErTableDrag(table);
    h.editor.moveErTable(table, 100, 100);
    h.editor.moveErTable(table, 200, 100);
    h.editor.endErTableDrag();
    const first = readNodes(h.doc);
    h.editor.beginErTableDrag(table);
    h.editor.moveErTable(table, 400, 100);
    h.editor.endErTableDrag();
    h.history.undo();
    expect(readNodes(h.doc)).toEqual(first);
    h.close();
  });
});
