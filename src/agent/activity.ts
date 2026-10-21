import * as Y from "yjs";
import { addNode, readNodes, type StyledNode } from "@/canvas/doc";
import { type Box, nodeBounds, type Point } from "@/canvas/geometry";
import { unionBounds } from "@/canvas/selection";
import { type AgentEdit, agentEditSchema, editKey, writeEdits } from "./edits";

// What the agent is working on while it writes edits and while they wait for
// a decision: the area (top-level frames, or loose elements) others may not
// edit meanwhile, its box and where the agent's cursor is. Published through
// the page's awareness (CanvasEditor.setAgent).

export interface AgentWork {
  // «правит PROD» — after «Агент · ».
  label: string;
  // Frame names, for «Фрейм PROD закрыт…» («» when it works on the page).
  place: string;
  area: string[];
  box: Box | null;
  cursor: Point | null;
}

// The edits that have arrived so far: the complete objects of the array in
// an edits block that may still be streaming.
export function partialEdits(answer: string): AgentEdit[] {
  const edits: AgentEdit[] = [];
  for (const match of answer.matchAll(/<edits[^>]*>([\s\S]*?)(?:<\/edits>|$)/g)) {
    edits.push(...completeObjects(match[1] ?? ""));
  }
  return edits;
}

function completeObjects(body: string): AgentEdit[] {
  const edits: AgentEdit[] = [];
  let depth = 0;
  let from = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === "{") {
      if (depth === 0) from = i;
      depth++;
    } else if (char === "}" && depth > 0) {
      depth--;
      if (depth === 0 && from !== -1) {
        try {
          const parsed = agentEditSchema.safeParse(JSON.parse(body.slice(from, i + 1)));
          if (parsed.success) edits.push(parsed.data);
        } catch {
          // A broken object: skipped, like in the finished block.
        }
        from = -1;
      }
    }
  }
  return edits;
}

const centre = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

export function agentWork(
  nodes: readonly StyledNode[],
  edits: readonly AgentEdit[],
  ids: Readonly<Record<string, string>> = {},
): AgentWork {
  // Nothing written yet (an answer still in its words): no page copy.
  if (edits.length === 0) {
    return { label: "правит схему", place: "", area: [], box: null, cursor: null };
  }
  // Use the same geometry as the saved edit: diagram dimensions come from
  // their content and a new result frame may move clear of existing sheets.
  const effectiveIds = { ...ids };
  for (const [i, edit] of edits.entries()) {
    const key = editKey(edit);
    if (key && !effectiveIds[key]) effectiveIds[key] = `agent-preview:${i}`;
  }
  const preview = new Y.Doc();
  let after: StyledNode[];
  try {
    for (const node of nodes) addNode(preview, node, node.id);
    writeEdits(preview, edits, effectiveIds);
    after = readNodes(preview);
  } finally {
    preview.destroy();
  }
  const byId = new Map([...nodes, ...after].map((node) => [node.id, node]));
  const existing = new Set(nodes.map((node) => node.id));
  const all = [...byId.keys()];
  const added = new Map<string, Box>();
  for (const edit of edits) {
    if (edit.op === "add" || edit.op === "wrap") {
      const made = byId.get(effectiveIds[edit.key] ?? "");
      if (made) added.set(edit.key, nodeBounds(made));
    }
  }
  const resolve = (ref: string): StyledNode | undefined => {
    const exact = byId.get(effectiveIds[ref] ?? ref);
    if (exact || ref.length < 4) return exact;
    const matches = all.filter((id) => id.startsWith(ref));
    return matches.length === 1 ? byId.get(matches[0] as string) : undefined;
  };
  // The outermost frame holding a block (itself when on the page).
  const top = (node: StyledNode): StyledNode => {
    let current = node;
    const seen = new Set<string>();
    while (current.type !== "line" && current.parent && !seen.has(current.id)) {
      seen.add(current.id);
      const parent = byId.get(current.parent);
      if (!parent) break;
      current = parent;
    }
    return current;
  };
  const area = new Map<string, StyledNode>();
  const take = (node: StyledNode | undefined) => {
    if (!node) return;
    if (node.type === "line") {
      const ends = [node.startBinding?.nodeId, node.endBinding?.nodeId].map((id) =>
        id ? byId.get(id) : undefined,
      );
      const frames = ends.flatMap((end) => (end ? [top(end)] : []));
      if (frames.length > 0 && frames.every((frame) => frame.type === "frame")) {
        for (const frame of frames) if (existing.has(frame.id)) area.set(frame.id, frame);
      } else {
        if (existing.has(node.id)) area.set(node.id, node);
      }
      return;
    }
    const outer = top(node);
    if (existing.has(outer.id)) area.set(outer.id, outer);
  };
  let cursor: Point | null = null;
  const boxes: Box[] = [];
  const at = (ref: string): Point | null => {
    const box = added.get(ref);
    if (box) return centre(box);
    const node = resolve(ref);
    return node ? centre(nodeBounds(node)) : null;
  };
  for (const edit of edits) {
    switch (edit.op) {
      case "set":
      case "delete":
        take(resolve(edit.id));
        if (edit.op === "set" && edit.parent) take(resolve(edit.parent));
        cursor = at(edit.id) ?? cursor;
        break;
      case "add":
        if (edit.parent) take(resolve(edit.parent));
        {
          const made = resolve(edit.key);
          if (made) {
            boxes.push(nodeBounds(top(made)));
            cursor = centre(nodeBounds(made));
          }
        }
        break;
      case "connect":
        take(resolve(edit.from));
        take(resolve(edit.to));
        cursor = at(edit.to) ?? at(edit.from) ?? cursor;
        break;
      case "wrap":
        for (const id of edit.ids) take(resolve(id));
        cursor = at(edit.key) ?? cursor;
        break;
      case "bundle":
        take(resolve(edit.block));
        for (const link of edit.links ?? []) take(resolve(link));
        cursor = at(edit.block) ?? cursor;
        break;
    }
  }
  const frames = [...area.values()].filter((node) => node.type === "frame");
  const list = (names: string[]) =>
    names.length === 0
      ? ""
      : names.length <= 2
        ? names.map((name) => `«${name}»`).join(" и ")
        : `${names.length} ${names.length < 5 ? "фрейма" : "фреймов"}`;
  const locked = frames.map((frame) => frame.text.trim() || "Фрейм");
  // New frames it draws count for the label, not for what it locks.
  const drawn = edits.flatMap((edit) =>
    edit.op === "add" && edit.type === "frame" ? [edit.text?.trim() || "Фрейм"] : [],
  );
  const place = list(locked);
  const named = list([...locked, ...drawn]);
  return {
    label: named ? `правит ${named}` : "правит схему",
    place,
    area: [...area.keys()],
    box: unionBounds([...[...area.values()].map((node) => nodeBounds(node)), ...boxes]),
    cursor,
  };
}
