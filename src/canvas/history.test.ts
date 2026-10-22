import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { addNode, deleteNode, readNodes, setOrder, updateNode, updateNodeStyle } from "./doc";
import { History } from "./history";

const square = { type: "rect", x: 0, y: 0, width: 32, height: 32 } as const;

function setup() {
  const doc = new Y.Doc();
  let selection: string[] = [];
  let time = 0;
  const onChange = vi.fn();
  const history = new History(doc, {
    onChange,
    getSelection: () => selection,
    setSelection: (ids) => {
      selection = ids;
    },
    now: () => time,
  });
  return {
    doc,
    history,
    onChange,
    select: (ids: string[]) => {
      selection = ids;
    },
    selection: () => selection,
    tick: (ms: number) => {
      time += ms;
    },
  };
}

describe("History.discard", () => {
  it("forgets a step that put something in and took it out again", () => {
    const { doc, history } = setup();
    history.step();
    addNode(doc, square, "a");
    history.step();
    addNode(doc, { ...square, type: "text" }, "t");
    updateNode(doc, "t", { width: 64 });
    deleteNode(doc, "t");
    history.discard();
    history.step();
    // The step before it is the one undone.
    expect(history.undo()).toBe(true);
    expect(readNodes(doc)).toEqual([]);
    expect(history.canUndo).toBe(false);
  });

  it("keeps the step when it holds nothing of its own (an earlier step stays)", () => {
    const { doc, history } = setup();
    history.step();
    addNode(doc, square, "a");
    history.step();
    history.discard();
    expect(history.canUndo).toBe(true);
    history.undo();
    expect(readNodes(doc)).toEqual([]);
  });
});

describe("History", () => {
  it("undoes and redoes whole steps", () => {
    const { doc, history } = setup();
    history.step();
    addNode(doc, square, "a");
    history.step();
    for (const x of [16, 32, 48]) {
      updateNode(doc, "a", { x }); // one drag
    }
    history.step();
    expect(history.undo()).toBe(true);
    expect(readNodes(doc)[0]).toMatchObject({ x: 0 });
    history.undo();
    expect(readNodes(doc)).toEqual([]);
    expect(history.canUndo).toBe(false);
    history.redo();
    history.redo();
    expect(readNodes(doc)[0]).toMatchObject({ x: 48 });
  });

  it("restores deleted nodes with their style and z-order", () => {
    const { doc, history } = setup();
    addNode(doc, square, "a");
    addNode(doc, { ...square, style: { fillColor: "#eaf2fd" } }, "b");
    history.step();
    setOrder(doc, ["b", "a"]);
    history.step();
    deleteNode(doc, "b");
    history.undo();
    expect(readNodes(doc).map((n) => n.id)).toEqual(["b", "a"]);
    expect(readNodes(doc)[0]?.style.fillColor).toBe("#eaf2fd");
    history.undo();
    expect(readNodes(doc).map((n) => n.id)).toEqual(["a", "b"]);
  });

  it("merges repeated edits of one kind within the window", () => {
    const { doc, history, tick } = setup();
    addNode(doc, square, "a");
    for (const strokeWidth of [3, 4, 5]) {
      history.step("style:strokeWidth");
      updateNodeStyle(doc, "a", { strokeWidth });
      tick(100);
    }
    tick(2000);
    history.step("style:strokeWidth");
    updateNodeStyle(doc, "a", { strokeWidth: 9 });
    history.undo();
    expect(readNodes(doc)[0]?.style.strokeWidth).toBe(5);
    history.undo();
    expect(readNodes(doc)[0]?.style.strokeWidth).toBe(2);
  });

  it("never undoes collaborators' edits", () => {
    const { doc, history } = setup();
    addNode(doc, square, "a");
    history.step();
    updateNode(doc, "a", { x: 16 });
    // A collaborator moves y meanwhile (remote updates carry a non-null origin).
    const remote = new Y.Doc();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc));
    remote.getMap<Y.Map<unknown>>("nodes").get("a")?.set("y", 64);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote, Y.encodeStateVector(doc)), "provider");
    history.undo();
    expect(readNodes(doc)[0]).toMatchObject({ x: 0, y: 64 });
  });

  it("restores the selection from before the step", () => {
    const { doc, history, select, selection } = setup();
    addNode(doc, square, "a");
    // Like the editor: an observer drops deleted nodes from the selection,
    // before Yjs records the step.
    doc.getMap("nodes").observe(() => {
      select(selection().filter((id) => doc.getMap("nodes").has(id)));
    });
    select(["a"]);
    history.step();
    deleteNode(doc, "a");
    expect(selection()).toEqual([]);
    history.undo();
    expect(selection()).toEqual(["a"]);
    history.redo();
    history.undo();
    expect(selection()).toEqual(["a"]);
  });
});
