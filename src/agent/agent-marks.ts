import type { EditRecord } from "./edits";

// What the agent's latest edits did, as the canvas outlines it (the
// editor's `renderAgentMarks`): what they added or changed, in green, until
// the next pointer down or key press; «Показать на холсте» outlines it
// again. A frame the agent added in this tab carries «Новый фрейм · агент»
// after its name while it is outlined — the label is not stored, so it goes
// with the outlines and never stays on the page.

export type AgentMark = "added" | "changed";

export const AGENT_FRAME_LABEL = "Новый фрейм · агент";

export class AgentMarks {
  private readonly marks = new Map<string, AgentMark>();
  // Frames the agent added in this tab (they keep their label while outlined).
  private readonly frames = new Set<string>();

  get size(): number {
    return this.marks.size;
  }

  get(id: string): AgentMark | undefined {
    return this.marks.get(id);
  }

  // An answer's block written: what it added is «added», what it changed
  // «changed» (unless added before).
  apply(records: readonly EditRecord[]): void {
    for (const record of records) {
      for (const change of record.changes) {
        if (change.kind === "add") {
          this.marks.set(change.id, "added");
          if (change.fields.type === "frame") this.frames.add(change.id);
        } else if (!this.marks.has(change.id)) {
          this.marks.set(change.id, "changed");
        }
      }
    }
  }

  // Rolled back: what those edits did is not outlined any more.
  forget(records: readonly EditRecord[]): void {
    for (const record of records) {
      for (const change of record.changes) this.marks.delete(change.id);
    }
  }

  // «Показать на холсте»: these (on the page) outlined again.
  show(ids: readonly string[]): void {
    for (const id of ids) if (!this.marks.has(id)) this.marks.set(id, "changed");
  }

  // The next action on the canvas; false when nothing was outlined.
  clear(): boolean {
    if (this.marks.size === 0) return false;
    this.marks.clear();
    return true;
  }

  // A frame's label above it: its name, and «Новый фрейм · агент» while the
  // agent's frame is outlined.
  frameLabel(frame: { id: string; text: string }): string {
    const name = frame.text.trim().split("\n")[0] || "Фрейм";
    return this.frames.has(frame.id) && this.marks.has(frame.id)
      ? `${name} · ${AGENT_FRAME_LABEL}`
      : name;
  }

  // The labels of the agent's frames labelled now (`byId`: the page's
  // nodes), for what reads the canvas without seeing it.
  labelled(byId: ReadonlyMap<string, { id: string; text: string }>): string[] {
    return [...this.frames].flatMap((id) => {
      const frame = byId.get(id);
      return frame && this.marks.has(id) ? [this.frameLabel(frame)] : [];
    });
  }
}
