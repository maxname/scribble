// Component instances in the editor (components.ts): they show their
// masters from the page's list without writing to the page; an instance's
// form or icons edited go to its component (onComponentEdit) and into its
// own cached copy; a block becomes an instance in one write, and «Отвязать»
// makes it plain again.
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { componentIndex } from "./components";
import { addNode, type NodeReader, observeNodes, readNodes, type StyledNode } from "./doc";
import { CanvasEditor, type EditorState } from "./editor";
import { DEFAULT_STYLE } from "./style";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);
vi.mock("./render", async (original) => ({
  ...(await original<typeof import("./render")>()),
  unhintCanvasText: () => {},
}));
const HOST = {
  getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, width: 800, height: 600 }),
} as unknown as HTMLElement;

const ICON = "6f1d1c4e-8a9b-4c3d-9e2f-1a2b3c4d5e6f";
const MASTER = {
  id: "m",
  type: "shape",
  kind: "database",
  x: 0,
  y: 0,
  width: 96,
  height: 80,
  text: "Postgres",
};
const list = (master: Record<string, unknown> = MASTER) =>
  componentIndex([{ id: "c1", name: "Postgres", master }]);

function page() {
  const doc = new Y.Doc();
  addNode(doc, { type: "rect", x: 0, y: 0, width: 128, height: 64, text: "Orders" }, "a");
  addNode(
    doc,
    { type: "rect", x: 200, y: 0, width: 128, height: 64, componentRef: "c1", text: "old" },
    "i",
  );
  return doc;
}

function editorOn(doc: Y.Doc) {
  let state: EditorState | null = null;
  const edits: [string, Record<string, unknown>][] = [];
  const editor = new CanvasEditor(HOST, doc, {
    readOnly: false,
    dark: false,
    defaultStyle: DEFAULT_STYLE,
    onChange: (next) => {
      state = next;
    },
    onComponentEdit: (id, patch) => edits.push([id, patch]),
  });
  const inner = editor as unknown as {
    sync(): void;
    reader: NodeReader;
    nodes: StyledNode[];
    selectedIds: string[];
  };
  let transactions = 0;
  let syncing = false;
  doc.on("beforeTransaction", () => {
    if (syncing) transactions++;
  });
  const sync = () => {
    syncing = true;
    try {
      inner.sync();
    } finally {
      syncing = false;
    }
  };
  observeNodes(doc, (transaction) => {
    inner.reader.forget(transaction);
    sync();
  });
  return {
    editor,
    edits,
    select: (ids: string[]) => {
      inner.selectedIds = ids;
      sync();
    },
    setComponents: (index: ReturnType<typeof list>) => {
      editor.setComponents(index);
      sync();
    },
    shown: (id: string) => inner.nodes.find((node) => node.id === id),
    selection: () => (state as EditorState | null)?.selection ?? null,
    writesWhileSyncing: () => transactions,
  };
}

const stored = (doc: Y.Doc, id: string) => readNodes(doc).find((node) => node.id === id);

describe("component instances in the editor", () => {
  it("show their master from the list; the page is not written", () => {
    const doc = page();
    const on = editorOn(doc);
    on.setComponents(list());
    expect(on.shown("i")).toMatchObject({ type: "shape", kind: "database", text: "Postgres" });
    expect(stored(doc, "i")).toMatchObject({ type: "rect", text: "old" });
    on.select(["i"]);
    expect(on.selection()?.component).toEqual({
      id: "c1",
      name: "Postgres",
      deleted: false,
      count: 1,
    });
    expect(on.selection()?.canSaveComponent).toBe(false);
    // Gone from the list: its own copy, «Компонент удалён».
    on.setComponents(componentIndex([]));
    expect(on.shown("i")?.text).toBe("old");
    expect(on.selection()?.component).toMatchObject({ deleted: true, name: "old" });
    expect(on.writesWhileSyncing()).toBe(0);
  });

  it("send an instance's icons and form to its component, cached in the instance too", () => {
    const doc = page();
    const on = editorOn(doc);
    on.setComponents(list());
    on.select(["i"]);
    on.editor.setIcons([ICON]);
    expect(on.edits).toEqual([["c1", { icons: [ICON], iconLooks: {} }]]);
    // Shown at once; the instance's copy follows.
    expect(on.shown("i")).toMatchObject({ icons: [ICON] });
    expect(stored(doc, "i")).toMatchObject({ icons: [ICON] });
    on.editor.setShape("queue");
    expect(on.edits[1]).toEqual(["c1", { type: "shape", kind: "queue" }]);
    expect(on.shown("i")).toMatchObject({ kind: "queue" });
    // A plain block's edits stay its own.
    on.select(["a"]);
    on.editor.setIcons([ICON]);
    expect(on.edits).toHaveLength(2);
  });

  it("make a block an instance in one write, and a plain block again on «Отвязать»", () => {
    const doc = page();
    const on = editorOn(doc);
    const index = list();
    on.setComponents(index);
    on.select(["a"]);
    expect(on.selection()?.canSaveComponent).toBe(true);
    expect(on.editor.componentSource()?.id).toBe("a");
    let transactions = 0;
    doc.on("afterTransaction", () => transactions++);
    expect(on.editor.makeInstance("a", index.get("c1") as never)).toBe(true);
    expect(transactions).toBe(1);
    expect(stored(doc, "a")).toMatchObject({
      componentRef: "c1",
      type: "shape",
      kind: "database",
      text: "Postgres",
      x: 0,
      width: 128,
    });
    expect(on.selection()?.component?.count).toBe(2);
    on.editor.unlinkComponent();
    const plain = stored(doc, "a");
    expect(plain).toMatchObject({ type: "shape", kind: "database", text: "Postgres" });
    expect(plain).not.toHaveProperty("componentRef");
  });

  it("keep what they show as their copy before their component is deleted", () => {
    const doc = page();
    const on = editorOn(doc);
    on.setComponents(list());
    on.editor.keepInstanceCopies("c1");
    on.setComponents(componentIndex([]));
    expect(on.shown("i")).toMatchObject({ kind: "database", text: "Postgres", componentRef: "c1" });
  });
});
