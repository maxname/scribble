import { nodeStyleSchema } from "@shared/schemas";
import * as Y from "yjs";
import { z } from "zod";
import {
  addNode,
  deleteNode,
  MAX_TEXT_LENGTH,
  type NewNode,
  NODES,
  ORDER,
  parseNodeFields,
  readNodes,
  type StyledNode,
  updateNodeRich,
  updateNodeStyle,
  writeNodeFields,
} from "@/canvas/doc";
import { FRAME_TYPES } from "@/canvas/frame-types";
import { type Box, snap } from "@/canvas/geometry";
import { layoutMindmap, parseMindmap } from "@/canvas/mindmap";
import { parseOutline } from "@/canvas/mindmap-text";
import { layoutSequence, parseSequence, type SequenceSettings } from "@/canvas/sequence";
import { parseMermaidSequence } from "@/canvas/sequence-text";
import { isShapeKind } from "@/canvas/shapes";
import { STICKER_COLORS, type StickerNote } from "@/canvas/sticker";
import { FRAME_STYLE, type NodeStyle } from "@/canvas/style";

// Participants named like a block of the page stand for it (its name and
// kind come from the block).
function linkParticipants(
  settings: SequenceSettings,
  nodes: readonly StyledNode[],
): SequenceSettings {
  const blocks = nodes.filter((node) =>
    ["rect", "ellipse", "triangle", "shape"].includes(node.type),
  );
  return {
    ...settings,
    participants: settings.participants.map((participant) => {
      if (participant.ref) return participant;
      const name = participant.name.trim().toLowerCase();
      const block = blocks.find(
        (node) => node.text.trim().split("\n")[0]?.trim().toLowerCase() === name,
      );
      return block ? { ...participant, ref: block.id } : participant;
    }),
  };
}

// The agent's proposals: a block of edits at the end of its answer,
//   <edits>[{"op":"set","id":"a1b2c3d4","text":"HTTPS"}, …]</edits>
// shown on the canvas before they are applied (the editor writes them into a
// copy of the page) and written in one undo step when the user applies them.
// Ids may be the 8-character prefixes the agent saw; new elements get a `key`
// the later edits refer to.

const ref = z.string().trim().min(1).max(100);
const coord = z.number().finite().min(-1e6).max(1e6);
const size = z.number().finite().min(8).max(20_000);
const text = z.string().max(MAX_TEXT_LENGTH);
const style = nodeStyleSchema.partial();

export const agentEditSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("set"),
    id: ref,
    text: text.optional(),
    style: style.optional(),
    x: coord.optional(),
    y: coord.optional(),
    width: size.optional(),
    height: size.optional(),
    // A frame's id (or key) to move the block into; null: onto the page.
    parent: ref.nullable().optional(),
    // A sequence diagram's scenario as Mermaid, a mind map's outline.
    mermaid: z.string().max(20_000).optional(),
    outline: z.string().max(20_000).optional(),
  }),
  z.object({
    op: z.literal("add"),
    key: ref,
    type: z.enum(["rect", "ellipse", "shape", "frame", "sticker", "sequence", "mindmap"]),
    kind: z.string().optional(),
    // Frames: their type (a schema when left out).
    frameType: z.enum(FRAME_TYPES).optional(),
    // A sequence diagram's scenario (Mermaid), a mind map's outline.
    mermaid: z.string().max(20_000).optional(),
    outline: z.string().max(20_000).optional(),
    // Stickers: their colour and the element they are about.
    color: z.enum(STICKER_COLORS).optional(),
    attach: ref.optional(),
    text: text.optional(),
    x: coord,
    y: coord,
    width: size,
    height: size,
    parent: ref.optional(),
    style: style.optional(),
  }),
  z.object({
    op: z.literal("connect"),
    key: ref.optional(),
    from: ref,
    to: ref,
    text: text.optional(),
    style: style.optional(),
  }),
  z.object({ op: z.literal("delete"), id: ref }),
]);
export type AgentEdit = z.infer<typeof agentEditSchema>;

export const MAX_EDITS = 300;

export interface Proposal {
  edits: AgentEdit[];
  // New elements' keys → the ids they get (fixed, so the preview and the
  // applied edits share them).
  ids: Record<string, string>;
  // Edits that did not validate or could not be written (their elements
  // were gone): `edits` are the ones written.
  skipped: number;
}

// A proposal saved with a conversation, checked again (null: unusable).
export function restoreProposal(value: unknown): Proposal | null {
  if (typeof value !== "object" || value === null) return null;
  const { edits, ids, skipped } = value as Record<string, unknown>;
  if (!Array.isArray(edits) || typeof ids !== "object" || ids === null) return null;
  const valid = edits.flatMap((edit) => {
    const parsed = agentEditSchema.safeParse(edit);
    return parsed.success ? [parsed.data] : [];
  });
  const keys = Object.entries(ids).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  if (valid.length === 0) return null;
  return {
    edits: valid.slice(0, MAX_EDITS),
    ids: Object.fromEntries(keys),
    skipped: (typeof skipped === "number" ? skipped : 0) + edits.length - valid.length,
  };
}

// The node an agent's reference means: a new element's key, an id, or the
// only id starting with it.
export function resolver(nodes: readonly { id: string }[], ids: Record<string, string>) {
  const all = nodes.map((node) => node.id);
  const known = new Set(all);
  return (value: string): string | null => {
    const key = ids[value];
    if (key) return key;
    if (known.has(value)) return value;
    if (value.length < 4) return null;
    const matches = all.filter((id) => id.startsWith(value));
    return matches.length === 1 ? (matches[0] as string) : null;
  };
}

const LINE_DEFAULTS: Partial<NodeStyle> = {
  routing: "orthogonal",
  endArrow: "arrow",
  fillStyle: "none",
};

// How the elements an edit touched were before it (null: it did not exist),
// with their place in the z-order: enough to undo just that edit.
export interface NodeSnapshot {
  id: string;
  fields: Record<string, unknown> | null;
  index: number;
}

export interface EditRecord {
  // The edit's position in the answer's written edits.
  index: number;
  before: NodeSnapshot[];
}

function snapshot(doc: Y.Doc, ids: Iterable<string>): NodeSnapshot[] {
  const map = doc.getMap<Y.Map<unknown>>(NODES);
  const order = doc.getArray<string>(ORDER).toArray();
  return [...ids].map((id) => {
    const node = map.get(id);
    return {
      id,
      fields: node instanceof Y.Map ? (node.toJSON() as Record<string, unknown>) : null,
      index: order.indexOf(id),
    };
  });
}

// A frame goes with its content, a block with the lines attached to it.
function withDependents(doc: Y.Doc, ids: ReadonlySet<string>): Set<string> {
  const doomed = new Set(ids);
  const nodes = readNodes(doc);
  let grew = true;
  while (grew) {
    grew = false;
    for (const node of nodes) {
      if (doomed.has(node.id)) continue;
      const inside = node.type !== "line" && node.parent && doomed.has(node.parent);
      const attached =
        node.type === "line" &&
        [node.startBinding?.nodeId, node.endBinding?.nodeId].some((end) => end && doomed.has(end));
      if (inside || attached) {
        doomed.add(node.id);
        grew = true;
      }
    }
  }
  return doomed;
}

// Why an edit was not written: an element it names is not on the page (or
// was deleted earlier in the answer), its new element's id is taken, or it
// makes no sense (a line from a block to itself).
export type SkipReason = "missing" | "taken" | "invalid";

export interface WriteResult {
  // What was added or changed (to select or outline).
  touched: string[];
  // How to undo each written edit.
  records: EditRecord[];
  // The edits not written (by their index in `edits`).
  skipped: { index: number; reason: SkipReason }[];
}

// Writes edits into a page document (the real one, or a copy), in one
// transaction; edits whose elements are gone are skipped. `ids` gives new
// elements' keys their ids (shared by all of an answer's blocks); `first` is
// the index the first written edit gets among the answer's written edits.
// Each edit sees what the ones before it did (a block added, then renamed).
export function writeEdits(
  doc: Y.Doc,
  edits: readonly AgentEdit[],
  ids: Record<string, string>,
  defaults: Partial<NodeStyle> = {},
  first = 0,
): WriteResult {
  const map = doc.getMap<Y.Map<unknown>>(NODES);
  const nodes = readNodes(doc);
  // The node as it is now (earlier edits may have added or changed it).
  const nodeAt = (id: string) => {
    const fields = map.get(id);
    return fields instanceof Y.Map ? parseNodeFields(id, (key) => fields.get(key)) : null;
  };
  const resolve = resolver(nodes, ids);
  // Boxes of the blocks (existing and added), for line ends and parents.
  const boxes = new Map<string, Box & { frame: boolean }>();
  for (const node of nodes) {
    if (node.type !== "line") boxes.set(node.id, { ...node, frame: node.type === "frame" });
  }
  // New lines look like the page's lines.
  const pageLine = nodes.findLast((node) => node.type === "line");
  const lineStyle = pageLine ? { ...pageLine.style } : { ...defaults, ...LINE_DEFAULTS };
  const touched = new Set<string>();
  const gone = new Set<string>();
  const records: EditRecord[] = [];
  const skipped: WriteResult["skipped"] = [];
  const frameOf = (value: string | null | undefined) => {
    const id = value ? resolve(value) : null;
    return id && boxes.get(id)?.frame && !gone.has(id) ? id : null;
  };
  const record = (index: number, targets: Iterable<string>) =>
    records.push({ index: first + index, before: snapshot(doc, targets) });

  // Writes one edit; returns why it was not written (null: it was).
  const write = (edit: AgentEdit): SkipReason | null => {
    const index = records.length;
    if (edit.op === "set") {
      const id = resolve(edit.id);
      const node = id && !gone.has(id) ? nodeAt(id) : null;
      if (!id || !node) return "missing";
      record(index, [id]);
      if (node.type !== "line") {
        const geometry: Record<string, unknown> = {};
        if (edit.x !== undefined) geometry.x = snap(edit.x);
        if (edit.y !== undefined) geometry.y = snap(edit.y);
        if (edit.width !== undefined) geometry.width = Math.max(16, snap(edit.width));
        if (edit.height !== undefined) geometry.height = Math.max(16, snap(edit.height));
        if (edit.parent !== undefined) {
          const parent = frameOf(edit.parent);
          if (parent !== id) geometry.parent = parent;
        }
        writeNodeFields(doc, id, geometry);
        const box = boxes.get(id);
        if (box) boxes.set(id, { ...box, ...(geometry as Partial<Box>) });
      }
      if (edit.style) updateNodeStyle(doc, id, edit.style);
      // A new scenario or outline, keeping what stays the same.
      if (edit.mermaid !== undefined && node.type === "sequence") {
        const parsed = parseMermaidSequence(edit.mermaid, node.sequence ?? parseSequence(null));
        const sequence = linkParticipants(parsed.settings, readNodes(doc));
        const laid = layoutSequence(sequence, node);
        writeNodeFields(doc, id, { sequence, width: laid.width, height: laid.height });
      }
      if (edit.outline !== undefined && node.type === "mindmap") {
        const mindmap = parseOutline(edit.outline, node.mindmap ?? parseMindmap(null)).settings;
        const laid = layoutMindmap(mindmap, node);
        writeNodeFields(doc, id, { mindmap, width: laid.width, height: laid.height });
      }
      if (edit.text !== undefined) {
        const words = node.type === "frame" ? edit.text.replace(/\s+/g, " ").trim() : edit.text;
        if (node.rich) updateNodeRich(doc, id, null, words);
        else writeNodeFields(doc, id, { text: words });
      }
      touched.add(id);
    } else if (edit.op === "add") {
      const id = ids[edit.key];
      if (!id) return "invalid";
      if (map.has(id)) return "taken";
      const box = {
        x: snap(edit.x),
        y: snap(edit.y),
        width: Math.max(16, snap(edit.width)),
        height: Math.max(16, snap(edit.height)),
      };
      // A sticker: the agent's note on top of the diagram, «Агент» on it.
      if (edit.type === "sticker") {
        const target = resolve(edit.attach ?? "");
        const note: StickerNote = {
          color: edit.color ?? "yellow",
          size: "m",
          agent: true,
          at: new Date().toISOString(),
          ...(target && !gone.has(target) && boxes.has(target) && { attached: target }),
        };
        record(index, [id]);
        addNode(doc, { type: "sticker", ...box, note, text: edit.text ?? "" }, id);
        touched.add(id);
        return null;
      }
      const parent = frameOf(edit.parent);
      // A sequence diagram from its Mermaid, a mind map from its outline:
      // laid out by themselves, so only the corner counts.
      if (edit.type === "sequence" || edit.type === "mindmap") {
        const at = { x: box.x, y: box.y };
        const content =
          edit.type === "sequence"
            ? (() => {
                const sequence = linkParticipants(
                  parseMermaidSequence(edit.mermaid ?? "sequenceDiagram", {
                    participants: [],
                    items: [],
                  }).settings,
                  readNodes(doc),
                );
                const laid = layoutSequence(sequence, at);
                return { sequence, width: laid.width, height: laid.height };
              })()
            : (() => {
                const mindmap = parseOutline(edit.outline ?? `# ${edit.text ?? "Тема"}`, {
                  root: { id: "root", text: "", children: [] },
                }).settings;
                const laid = layoutMindmap(mindmap, at);
                return { mindmap, width: laid.width, height: laid.height };
              })();
        record(index, [id]);
        addNode(
          doc,
          {
            type: edit.type,
            ...at,
            ...content,
            ...(parent && { parent }),
            text: edit.type === "sequence" ? "Последовательность" : "Карта мыслей",
          },
          id,
        );
        boxes.set(id, { ...at, width: content.width, height: content.height, frame: false });
        touched.add(id);
        return null;
      }
      const kind = edit.type === "shape" && isShapeKind(edit.kind) ? edit.kind : undefined;
      const node: NewNode = {
        type: edit.type === "shape" && !kind ? "rect" : edit.type,
        ...box,
        ...(kind && { kind }),
        ...(parent && { parent }),
        ...(edit.type === "frame" &&
          edit.frameType &&
          edit.frameType !== "schema" && { frameType: edit.frameType }),
        text:
          edit.type === "frame" ? (edit.text ?? "").replace(/\s+/g, " ").trim() : (edit.text ?? ""),
        // Frames are sheets, like the ones the frame tool draws.
        style: { ...(edit.type === "frame" ? FRAME_STYLE : defaults), ...edit.style },
      };
      record(index, [id]);
      addNode(doc, node, id);
      boxes.set(id, { ...box, frame: edit.type === "frame" });
      touched.add(id);
    } else if (edit.op === "connect") {
      const from = resolve(edit.from);
      const to = resolve(edit.to);
      const a = from && !gone.has(from) ? boxes.get(from) : undefined;
      const b = to && !gone.has(to) ? boxes.get(to) : undefined;
      const id = edit.key ? ids[edit.key] : crypto.randomUUID();
      if (!from || !to || !a || !b) return "missing";
      if (from === to || !id) return "invalid";
      if (map.has(id)) return "taken";
      record(index, [id]);
      addNode(
        doc,
        {
          type: "line",
          x1: a.x + a.width / 2,
          y1: a.y + a.height / 2,
          x2: b.x + b.width / 2,
          y2: b.y + b.height / 2,
          startBinding: { nodeId: from, side: null },
          endBinding: { nodeId: to, side: null },
          text: edit.text ?? "",
          style: { ...lineStyle, ...edit.style },
        },
        id,
      );
      touched.add(id);
    } else {
      const id = resolve(edit.id);
      if (!id || gone.has(id) || !map.has(id)) return "missing";
      const doomed = withDependents(doc, new Set([id]));
      record(index, doomed);
      for (const victim of doomed) {
        deleteNode(doc, victim);
        gone.add(victim);
        boxes.delete(victim);
      }
    }
    return null;
  };
  doc.transact(() => {
    edits.forEach((edit, index) => {
      const reason = write(edit);
      if (reason) skipped.push({ index, reason });
    });
  });
  return { touched: [...touched].filter((id) => !gone.has(id)), records, skipped };
}

// Undoes edits from their records, newest first, in one transaction.
export function rollbackEdits(doc: Y.Doc, records: readonly EditRecord[]): void {
  const nodes = doc.getMap<Y.Map<unknown>>(NODES);
  const order = doc.getArray<string>(ORDER);
  doc.transact(() => {
    for (const { before } of [...records].reverse()) {
      for (const snap of [...before].reverse()) {
        const node = nodes.get(snap.id);
        if (!snap.fields) {
          if (node) deleteNode(doc, snap.id);
          continue;
        }
        if (node instanceof Y.Map) {
          for (const key of [...node.keys()]) if (!(key in snap.fields)) node.delete(key);
          for (const [key, value] of Object.entries(snap.fields)) {
            if (JSON.stringify(node.get(key)) !== JSON.stringify(value)) node.set(key, value);
          }
        } else {
          nodes.set(snap.id, new Y.Map(Object.entries(snap.fields)));
          const at = snap.index < 0 ? order.length : Math.min(snap.index, order.length);
          order.insert(at, [snap.id]);
        }
      }
    }
  });
}

// Writes a whole proposal (one block); returns what it added or changed.
export function writeProposal(
  doc: Y.Doc,
  proposal: Proposal,
  defaults: Partial<NodeStyle> = {},
): string[] {
  return writeEdits(doc, proposal.edits, proposal.ids, defaults).touched;
}

// One line of the proposal card: what changes where.
export interface ProposalRow {
  op: AgentEdit["op"];
  name: string;
  detail: string;
}

const STYLE_NAMES: Partial<Record<keyof NodeStyle, string>> = {
  fillColor: "заливка",
  fillStyle: "заливка",
  strokeColor: "граница",
  strokeStyle: "граница",
  strokeWidth: "толщина",
  textColor: "цвет текста",
  fontSize: "размер текста",
  bold: "жирный",
  startArrow: "стрелки",
  endArrow: "стрелки",
  routing: "маршрут",
};

const ADDED_NAMES: Record<string, string> = {
  rect: "блок",
  ellipse: "эллипс",
  shape: "фигура",
  frame: "фрейм",
  sticker: "стикер",
  sequence: "последовательность",
  mindmap: "карта мыслей",
};

const short = (value: string, max = 28) =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value;

export function describeProposal(nodes: readonly StyledNode[], proposal: Proposal): ProposalRow[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const resolve = resolver(nodes, proposal.ids);
  const added = new Map<string, string>();
  for (const edit of proposal.edits) {
    if (edit.op === "add") added.set(proposal.ids[edit.key] ?? "", edit.text?.trim() || "");
  }
  const nameOf = (value: string): string => {
    const id = resolve(value);
    if (!id) return "удалённый элемент";
    const node = byId.get(id);
    if (!node) return short(added.get(id) || "новый блок");
    if (node.type === "line") {
      const end = (bound: string | undefined) => (bound ? nameOf(bound) : "точка");
      return `${end(node.startBinding?.nodeId)} → ${end(node.endBinding?.nodeId)}`;
    }
    return short(node.text.trim().split("\n")[0] || ADDED_NAMES[node.type] || "блок");
  };
  return proposal.edits.map((edit): ProposalRow => {
    switch (edit.op) {
      case "set": {
        const changes = [
          ...(edit.text !== undefined ? [`«${short(edit.text.trim(), 20)}»`] : []),
          ...new Set(
            Object.keys(edit.style ?? {}).map(
              (key) => STYLE_NAMES[key as keyof NodeStyle] ?? "стиль",
            ),
          ),
          ...(["x", "y"].some((key) => key in edit) ? ["место"] : []),
          ...(["width", "height"].some((key) => key in edit) ? ["размер"] : []),
          ...(edit.parent !== undefined ? ["другой фрейм"] : []),
          ...(edit.mermaid !== undefined ? ["сценарий"] : []),
          ...(edit.outline !== undefined ? ["конспект"] : []),
        ];
        return { op: "set", name: nameOf(edit.id), detail: changes.join(", ") || "без изменений" };
      }
      case "add":
        return {
          op: "add",
          name: short(edit.text?.trim() || ADDED_NAMES[edit.type] || "блок"),
          detail: ADDED_NAMES[edit.type] ?? "блок",
        };
      case "connect":
        return {
          op: "connect",
          name: `${nameOf(edit.from)} → ${nameOf(edit.to)}`,
          detail: edit.text?.trim() ? `«${short(edit.text.trim(), 20)}»` : "связь",
        };
      default:
        return { op: "delete", name: nameOf(edit.id), detail: "удалить" };
    }
  });
}
