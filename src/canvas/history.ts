// Undo/redo for one user's edits on a page document. Y.UndoManager only
// tracks local transactions (origin null): updates from collaborators arrive
// with the provider as origin and are never undone.
import * as Y from "yjs";
import { NODES, ORDER } from "./doc";

// Consecutive changes of the same kind (e.g. one slider being dragged) merge
// into one step when they come this close together.
const MERGE_WINDOW_MS = 1000;

export class History {
  private readonly manager: Y.UndoManager;
  private lastMergeKey: string | null = null;
  private lastStepAt = 0;
  // How many steps were begun (a later write can tell whether its step is
  // still the current one: `stepCount`).
  private begun = 0;
  private externalTravel: Y.UndoManager[] | undefined;
  private readonly externalManagers = new Set<Y.UndoManager>();
  // Selection when the current step began. Captured in step(), not when Yjs
  // records the change: by then observers may already have dropped deleted
  // nodes from the selection.
  private selectionBefore: string[] = [];
  private readonly getSelection: () => string[];
  private readonly now: () => number;

  constructor(
    doc: Y.Doc,
    {
      onChange,
      getSelection,
      setSelection,
      now = Date.now,
    }: {
      onChange(): void;
      getSelection(): string[];
      setSelection(ids: string[]): void;
      now?: () => number;
    },
  ) {
    this.now = now;
    this.getSelection = getSelection;
    // Steps are delimited explicitly (see step()), never by time.
    this.manager = new Y.UndoManager([doc.getMap(NODES), doc.getArray(ORDER)], {
      captureTimeout: Number.POSITIVE_INFINITY,
    });
    // Each step remembers the selection from before it, restored on undo/redo.
    this.manager.on("stack-item-added", (event) => {
      if (!event.stackItem.meta.has("selection")) {
        event.stackItem.meta.set("selection", this.selectionBefore);
      }
      if (this.externalTravel) event.stackItem.meta.set("external", this.externalTravel);
      onChange();
    });
    this.manager.on("stack-item-popped", (event) => {
      const selection = event.stackItem.meta.get("selection");
      if (Array.isArray(selection)) {
        setSelection(selection as string[]);
      }
      onChange();
    });
    this.manager.on("stack-cleared", onChange);
  }

  // Starts a new undo step before an edit. Edits with the same `mergeKey`
  // within the merge window extend the current step instead.
  step(mergeKey?: string): void {
    const now = this.now();
    const merge =
      mergeKey !== undefined &&
      mergeKey === this.lastMergeKey &&
      now - this.lastStepAt < MERGE_WINDOW_MS;
    if (!merge) {
      this.manager.stopCapturing();
      this.selectionBefore = [...this.getSelection()];
      this.begun++;
    }
    this.lastMergeKey = mergeKey ?? null;
    this.lastStepAt = now;
  }

  // A project action can edit several Yjs documents. Their local undo managers
  // travel with the page's one visible history step, without tracking peers.
  attachExternal(managers: Y.UndoManager[]): void {
    const step = this.manager.undoStack.at(-1);
    if (!step) {
      for (const manager of managers) manager.destroy();
      return;
    }
    step.meta.set("external", [...(step.meta.get("external") ?? []), ...managers]);
    for (const manager of managers) this.externalManagers.add(manager);
  }

  private travel(direction: "undo" | "redo"): boolean {
    this.step();
    const stack = direction === "undo" ? this.manager.undoStack : this.manager.redoStack;
    this.externalTravel = stack.at(-1)?.meta.get("external");
    const result = this.manager[direction]();
    if (result) for (const manager of this.externalTravel ?? []) manager[direction]();
    this.externalTravel = undefined;
    return result !== null;
  }

  undo(): boolean {
    return this.travel("undo");
  }
  redo(): boolean {
    return this.travel("redo");
  }

  // Changes stay in the current step until the next one begins: a write
  // made later (an icon fetched for a block just put in) joins the step it
  // belongs to while this is still what it was then.
  get stepCount(): number {
    return this.begun;
  }

  get canUndo(): boolean {
    return this.manager.canUndo();
  }

  get canRedo(): boolean {
    return this.manager.canRedo();
  }

  destroy(): void {
    this.manager.destroy();
    for (const manager of this.externalManagers) manager.destroy();
  }
}
