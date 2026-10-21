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

  // The agent's frame, outlined now: drawn with a solid green outline and
  // its «Новый фрейм · агент» tag (`agentFrameTag`).
  isNewFrame(id: string): boolean {
    return this.frames.has(id) && this.marks.has(id);
  }

  // The labels of the agent's frames labelled now (`byId`: the page's
  // nodes) — «Оплата заказа · Новый фрейм · агент» —, for what reads the
  // canvas without seeing it.
  labelled(byId: ReadonlyMap<string, { id: string; text: string }>): string[] {
    return [...this.frames].flatMap((id) => {
      const frame = byId.get(id);
      if (!frame || !this.isNewFrame(id)) return [];
      const name = frame.text.trim().split("\n")[0] || "Фрейм";
      return [`${name} · ${AGENT_FRAME_LABEL}`];
    });
  }
}

// How far out (screen px) the agent's new frame is outlined, and its tag's
// height and side padding.
export const AGENT_FRAME_PAD = 6;
export const AGENT_TAG_HEIGHT = 20;
const AGENT_TAG_PAD = 8;
const AGENT_TAG_GAP = 4;

// The tag of the agent's new frame (`frame`: its box on screen; `textWidth`:
// its words' width): above the outline, its right edge on the outline's, as
// the design's 1.8 has it.
export function agentFrameTag(
  frame: { x: number; y: number; width: number; height: number },
  textWidth: number,
): { x: number; y: number; width: number; height: number } {
  const width = Math.ceil(textWidth) + AGENT_TAG_PAD * 2;
  return {
    x: frame.x + frame.width + AGENT_FRAME_PAD - width,
    y: frame.y - AGENT_FRAME_PAD - AGENT_TAG_GAP - AGENT_TAG_HEIGHT,
    width,
    height: AGENT_TAG_HEIGHT,
  };
}
