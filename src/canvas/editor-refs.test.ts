// References are read, never written, while the page is shown: the editor's
// derivation of a page with references and linked participants makes no
// transaction, and a reference outlives its block's deletion so that undoing
// the deletion brings the link back (decision R4).
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  addNode,
  deleteNode,
  type NodeReader,
  observeNodes,
  readNodes,
  type StyledNode,
} from "./doc";
import { CanvasEditor, type EditorState } from "./editor";
import { History } from "./history";
import { DEFAULT_STYLE } from "./style";

function page() {
  const doc = new Y.Doc();
  addNode(
    doc,
    { type: "shape", kind: "service", x: 0, y: 0, width: 128, height: 80, text: "Orders API" },
    "api",
  );
  addNode(
    doc,
    { type: "rect", x: 200, y: 0, width: 128, height: 80, ref: "api", text: "old" },
    "alias",
  );
  addNode(
    doc,
    {
      type: "sequence",
      x: 0,
      y: 200,
      width: 600,
      height: 400,
      sequence: {
        participants: [{ id: "p1", name: "old", kind: "service", tone: "blue", ref: "api" }],
        items: [],
      },
    },
    "seq",
  );
  return doc;
}

// The real editor on a page, not mounted (no Pixi, no layout): its document
// sync runs as it does on every change.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);
// Measuring words needs a canvas, which tests have not.
vi.mock("./render", async (original) => ({
  ...(await original<typeof import("./render")>()),
  unhintCanvasText: () => {},
}));
const HOST = {
  getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, width: 800, height: 600 }),
} as unknown as HTMLElement;

// The editor on `doc` with the sequence diagram selected (so the panel's
// view of it is derived too), observing the page as the mounted one does.
function editorOn(doc: Y.Doc) {
  let state: EditorState | null = null;
  const editor = new CanvasEditor(HOST, doc, {
    readOnly: false,
    dark: false,
    defaultStyle: DEFAULT_STYLE,
    onChange: (next) => {
      state = next;
    },
  });
  const inner = editor as unknown as {
    sync(): void;
    reader: NodeReader;
    nodes: StyledNode[];
    selectedIds: string[];
  };
  inner.selectedIds = ["seq"];
  // Transactions begun while the editor syncs (none expected).
  let writes = 0;
  let syncing = false;
  doc.on("beforeTransaction", () => {
    if (syncing) writes++;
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
  sync();
  return {
    shown: (id: string) => inner.nodes.find((node) => node.id === id),
    // The participant as the panel shows it, and its link.
    panel: () =>
      (state as EditorState | null)?.selection?.sequence?.settings.participants[0] ?? null,
    link: () => (state as EditorState | null)?.selection?.sequence?.links[0] ?? null,
    writes: () => writes,
  };
}

const stored = (doc: Y.Doc, id: string) => readNodes(doc).find((node) => node.id === id);
const participants = (doc: Y.Doc) => {
  const seq = stored(doc, "seq");
  return seq?.type === "sequence" ? seq.sequence?.participants : undefined;
};

describe("references on the canvas", () => {
  it("are derived when the page syncs, with no write to the document", () => {
    const doc = page();
    const { shown, panel, writes } = editorOn(doc);
    // Shown with the block's words and form; stored as they were.
    expect(shown("alias")).toMatchObject({ type: "shape", kind: "service", text: "Orders API" });
    expect(stored(doc, "alias")).toMatchObject({ type: "rect", text: "old" });
    expect(panel()).toMatchObject({ name: "Orders API", ref: "api" });
    // The block renamed: shown again, still without a write.
    doc.transact(() => doc.getMap<Y.Map<unknown>>("nodes").get("api")?.set("text", "Payments"));
    expect(shown("alias")?.text).toBe("Payments");
    expect(panel()?.name).toBe("Payments");
    expect(participants(doc)?.[0]?.name).toBe("old");
    expect(writes()).toBe(0);
  });

  it("keep their links while the block is gone, so undoing its deletion restores them", () => {
    const doc = page();
    const { shown, panel, link, writes } = editorOn(doc);
    const history = new History(doc, {
      onChange() {},
      getSelection: () => [],
      setSelection() {},
    });
    // Deleted without asking (as the agent does).
    history.step();
    deleteNode(doc, "api");
    expect(stored(doc, "alias")).toMatchObject({ ref: "api" });
    expect(participants(doc)?.[0]?.ref).toBe("api");
    // Meanwhile they show what they keep.
    expect(shown("alias")).toMatchObject({ type: "rect", text: "old" });
    expect(panel()).toMatchObject({ name: "old", ref: "api" });
    expect(link()).toMatchObject({ block: null, lost: true });
    expect(history.undo()).toBe(true);
    expect(shown("alias")?.text).toBe("Orders API");
    expect(panel()?.name).toBe("Orders API");
    expect(link()).toMatchObject({ block: { id: "api" }, lost: false });
    expect(writes()).toBe(0);
    history.destroy();
  });
});
