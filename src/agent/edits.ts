import { nodeStyleSchema } from "@shared/schemas";
import * as Y from "yjs";
import { z } from "zod";
import { containerLayoutPatches, parseContainer } from "@/canvas/container";
import { linkParticipants } from "@/canvas/convert";
import { diagramScale } from "@/canvas/diagram";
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
import { erFromModel, layoutEr, parseEr } from "@/canvas/er-diagram";
import { parseErDdl } from "@/canvas/er-text";
import { frameTree } from "@/canvas/frames";
import { type Box, snap } from "@/canvas/geometry";
import { layoutMindmap, parseMindmap } from "@/canvas/mindmap";
import { parseOutline } from "@/canvas/mindmap-text";
import { referrerLabel, referrersOf } from "@/canvas/refs";
import { layoutSequence, parseSequence } from "@/canvas/sequence";
import { parseMermaidSequence } from "@/canvas/sequence-text";
import { isShapeKind } from "@/canvas/shapes";
import { STICKER_COLORS, type StickerNote } from "@/canvas/sticker";
import { FRAME_STYLE, type NodeStyle } from "@/canvas/style";
import { parseDdl } from "@/diagram/ddl";
import { parseMermaidEr } from "@/diagram/er-mermaid";
import { resultFrame, resultFrameId } from "./result-frame";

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
    ddl: z.string().max(20_000).optional(),
  }),
  z.object({
    op: z.literal("add"),
    key: ref,
    type: z.enum([
      "rect",
      "ellipse",
      "shape",
      "frame",
      "container",
      "sticker",
      "sequence",
      "mindmap",
      "datamodel",
    ]),
    kind: z.string().optional(),
    // A sequence diagram's scenario (Mermaid), a mind map's outline.
    mermaid: z.string().max(20_000).optional(),
    outline: z.string().max(20_000).optional(),
    ddl: z.string().max(20_000).optional(),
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
  // The page schema the edits were made for (shared/page-schema.ts): the
  // page's when they were written. Absent on answers from before it was
  // recorded: they count as made for schema 0. Applied again only on a page
  // at the same schema (`reapplyBlocked` in agent-store.ts).
  schema?: number;
}

// A proposal saved with a conversation, checked again (null: unusable).
export function restoreProposal(value: unknown): Proposal | null {
  if (typeof value !== "object" || value === null) return null;
  const { edits, ids, skipped, schema } = value as Record<string, unknown>;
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
    ...(typeof schema === "number" && Number.isInteger(schema) && schema >= 0 && { schema }),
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

// What one edit did to one element: enough to undo just that edit, and to
// tell whether anyone changed the element since.
export type NodeChange =
  // The fields the edit changed, each as it was (undefined: not there) and
  // as the edit left it.
  | { kind: "set"; id: string; fields: Record<string, { before: unknown; after: unknown }> }
  // An element the edit made, as it made it.
  | { kind: "add"; id: string; fields: Record<string, unknown> }
  // An element the edit deleted (with a frame its content, with a block its
  // lines), and its place in the z-order.
  | { kind: "delete"; id: string; fields: Record<string, unknown>; index: number };

export interface EditRecord {
  // The edit's position in the answer's written edits.
  index: number;
  changes: NodeChange[];
}

type Fields = Record<string, unknown>;

const fieldsOf = (map: Y.Map<Y.Map<unknown>>, id: string): Fields | null => {
  const node = map.get(id);
  return node instanceof Y.Map ? (node.toJSON() as Fields) : null;
};

// Plain data compared by value (key order aside).
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Fields;
  const right = b as Fields;
  const keys = Object.keys(left).filter((key) => left[key] !== undefined);
  return (
    keys.length === Object.keys(right).filter((key) => right[key] !== undefined).length &&
    keys.every((key) => same(left[key], right[key]))
  );
}

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? (value as Fields)[key] : undefined;

// The elements an element hangs on: its frame, its line's ends, the element
// a sticker or callout is attached to.
function refsOf(get: (key: string) => unknown): string[] {
  return [
    get("parent"),
    field(get("startBinding"), "nodeId"),
    field(get("endBinding"), "nodeId"),
    field(get("note"), "attached"),
    field(get("callout"), "target"),
  ].filter((ref): ref is string => typeof ref === "string");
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
    if (node.type !== "line")
      boxes.set(node.id, { ...node, frame: node.type === "frame" || node.type === "container" });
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
  const order = doc.getArray<string>(ORDER);
  const record = (index: number, changes: NodeChange[]) =>
    records.push({ index: first + index, changes });
  // The element right after the edit made it.
  const added = (index: number, id: string) =>
    record(index, [{ kind: "add", id, fields: fieldsOf(map, id) ?? {} }]);

  // Writes one edit; returns why it was not written (null: it was).
  const write = (edit: AgentEdit): SkipReason | null => {
    const index = records.length;
    if (edit.op === "set") {
      const id = resolve(edit.id);
      const node = id && !gone.has(id) ? nodeAt(id) : null;
      if (!id || !node) return "missing";
      const erInput =
        node.type === "datamodel" && (edit.mermaid !== undefined || edit.ddl !== undefined)
          ? edit.ddl !== undefined
            ? parseDdl(edit.ddl)
            : parseMermaidEr(edit.mermaid ?? "erDiagram")
          : null;
      if (erInput && (erInput.errors.length > 0 || erInput.model.tables.length === 0))
        return "invalid";
      const was = fieldsOf(map, id) ?? {};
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
        // Laid out in its own units, drawn at its scale (diagram.ts).
        const laid = layoutSequence(sequence, node);
        const scale = diagramScale(node);
        writeNodeFields(doc, id, {
          sequence,
          width: laid.width * scale,
          height: laid.height * scale,
        });
      }
      if (edit.outline !== undefined && node.type === "mindmap") {
        const mindmap = parseOutline(edit.outline, node.mindmap ?? parseMindmap(null)).settings;
        const laid = layoutMindmap(mindmap, node);
        const scale = diagramScale(node);
        writeNodeFields(doc, id, {
          mindmap,
          width: laid.width * scale,
          height: laid.height * scale,
        });
      }
      if (node.type === "datamodel" && erInput) {
        let serial = 0;
        const newId = () => `${id.slice(0, 70)}:er:${++serial}:${crypto.randomUUID().slice(0, 8)}`;
        const er =
          edit.ddl !== undefined
            ? parseErDdl(edit.ddl, node.er ?? parseEr(null), newId).settings
            : {
                ...erFromModel(erInput.model, newId),
                notation: node.er?.notation ?? "crow",
                showTypes: node.er?.showTypes ?? true,
                keysOnly: node.er?.keysOnly ?? false,
              };
        const laid = layoutEr(er);
        const scale = diagramScale(node);
        writeNodeFields(doc, id, { er, width: laid.width * scale, height: laid.height * scale });
      }
      if (edit.text !== undefined) {
        const words = node.type === "frame" ? edit.text.replace(/\s+/g, " ").trim() : edit.text;
        if (node.rich) updateNodeRich(doc, id, null, words);
        else writeNodeFields(doc, id, { text: words });
      }
      const now = fieldsOf(map, id) ?? {};
      const changed: Record<string, { before: unknown; after: unknown }> = {};
      for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
        if (!same(was[key], now[key])) changed[key] = { before: was[key], after: now[key] };
      }
      const changes: NodeChange[] = [{ kind: "set", id, fields: changed }];
      const current = nodeAt(id);
      const holder =
        current && current.type !== "line" && current.parent ? nodeAt(current.parent) : null;
      if (current && current.type !== "line" && holder?.type === "frame" && holder.agentCreated) {
        const size = {
          width: Math.max(holder.width, current.x - holder.x + current.width + 32),
          height: Math.max(holder.height, current.y - holder.y + current.height + 32),
        };
        const fields: Record<string, { before: unknown; after: unknown }> = {};
        if (size.width !== holder.width) fields.width = { before: holder.width, after: size.width };
        if (size.height !== holder.height)
          fields.height = { before: holder.height, after: size.height };
        if (Object.keys(fields).length) {
          writeNodeFields(doc, holder.id, size);
          boxes.set(holder.id, { ...holder, ...size, frame: true });
          touched.add(holder.id);
          changes.push({ kind: "set", id: holder.id, fields });
        }
      }
      record(index, changes);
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
        addNode(doc, { type: "sticker", ...box, note, text: edit.text ?? "" }, id);
        added(index, id);
        touched.add(id);
        return null;
      }
      let parent = frameOf(edit.parent);
      // Text diagrams are self-contained objects inside a printable result
      // frame. Existing explicitly chosen parents are kept.
      if (edit.type === "sequence" || edit.type === "mindmap" || edit.type === "datamodel") {
        let at = { x: box.x, y: box.y };
        const content = (() => {
          if (edit.type === "sequence") {
            const sequence = linkParticipants(
              parseMermaidSequence(edit.mermaid ?? "sequenceDiagram", {
                participants: [],
                items: [],
              }).settings,
              readNodes(doc),
            );
            const laid = layoutSequence(sequence, at);
            return { sequence, width: laid.width, height: laid.height };
          }
          if (edit.type === "mindmap") {
            const mindmap = parseOutline(edit.outline ?? `# ${edit.text ?? "Тема"}`, {
              root: { id: "root", text: "", children: [] },
            }).settings;
            const laid = layoutMindmap(mindmap, at);
            return { mindmap, width: laid.width, height: laid.height };
          }
          const parsed =
            edit.ddl !== undefined
              ? parseDdl(edit.ddl)
              : parseMermaidEr(edit.mermaid ?? "erDiagram");
          if (parsed.model.tables.length === 0) return null;
          let serial = 0;
          const er = erFromModel(parsed.model, () => `${id}:er:${++serial}`);
          const laid = layoutEr(er);
          return { er, width: laid.width, height: laid.height };
        })();
        if (!content) return "invalid";
        const name =
          edit.type === "sequence"
            ? "Последовательность"
            : edit.type === "mindmap"
              ? "Карта мыслей"
              : "Модель данных";
        let madeFrame: string | null = null;
        if (!parent) {
          if (map.has(resultFrameId(id))) return "taken";
          const frame = resultFrame(
            id,
            { ...at, width: content.width, height: content.height },
            edit.text?.trim() || name,
            readNodes(doc),
          );
          addNode(doc, frame.node, frame.id);
          parent = frame.id;
          madeFrame = frame.id;
          at = frame.origin;
          boxes.set(frame.id, { ...frame.node, frame: true });
          touched.add(frame.id);
        }
        addNode(doc, { type: edit.type, ...at, ...content, parent, text: name }, id);
        const holder = parent ? nodeAt(parent) : null;
        const frameChanges: NodeChange[] = [];
        if (!madeFrame && holder?.type === "frame" && holder.agentCreated && !holder.format) {
          const fields: Record<string, { before: unknown; after: unknown }> = {};
          const width = Math.max(holder.width, at.x - holder.x + content.width + 32);
          const height = Math.max(holder.height, at.y - holder.y + content.height + 32);
          if (width !== holder.width) fields.width = { before: holder.width, after: width };
          if (height !== holder.height) fields.height = { before: holder.height, after: height };
          if (Object.keys(fields).length) {
            writeNodeFields(doc, holder.id, { width, height });
            boxes.set(holder.id, { ...holder, width, height, frame: true });
            touched.add(holder.id);
            frameChanges.push({ kind: "set", id: holder.id, fields });
          }
        }
        // Remove the child before its frame when this one edit is rolled back.
        record(index, [
          { kind: "add", id, fields: fieldsOf(map, id) ?? {} },
          ...(madeFrame
            ? [{ kind: "add" as const, id: madeFrame, fields: fieldsOf(map, madeFrame) ?? {} }]
            : []),
          ...frameChanges,
        ]);
        boxes.set(id, { ...at, width: content.width, height: content.height, frame: false });
        touched.add(id);
        return null;
      }
      const kind = edit.type === "shape" && isShapeKind(edit.kind) ? edit.kind : undefined;
      const node: NewNode = {
        type: edit.type === "shape" && !kind ? "rect" : edit.type,
        ...box,
        ...(kind && { kind }),
        ...(edit.type === "container" && { container: parseContainer(null) }),
        ...(edit.type === "frame" && { agentCreated: true as const }),
        ...(parent && { parent }),
        text:
          edit.type === "frame" ? (edit.text ?? "").replace(/\s+/g, " ").trim() : (edit.text ?? ""),
        // Frames are sheets, like the ones the frame tool draws.
        style: { ...(edit.type === "frame" ? FRAME_STYLE : defaults), ...edit.style },
      };
      addNode(doc, node, id);
      added(index, id);
      boxes.set(id, { ...box, frame: edit.type === "frame" || edit.type === "container" });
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
      added(index, id);
      touched.add(id);
    } else {
      const id = resolve(edit.id);
      if (!id || gone.has(id) || !map.has(id)) return "missing";
      const doomed = withDependents(doc, new Set([id]));
      const places = order.toArray();
      record(
        index,
        [...doomed].map((victim) => ({
          kind: "delete",
          id: victim,
          fields: fieldsOf(map, victim) ?? {},
          index: places.indexOf(victim),
        })),
      );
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
    // What the layouts moved of the edits' own elements is how the edits
    // left them (a rollback compares with that).
    const settled = settleLayouts(doc);
    for (const record of records) {
      for (const change of record.changes) {
        const patch = settled.get(change.id);
        if (!patch) continue;
        if (change.kind === "add") change.fields = fieldsOf(map, change.id) ?? change.fields;
        if (change.kind !== "set") continue;
        for (const [key, value] of Object.entries(patch)) {
          const field = change.fields[key];
          if (field) field.after = value;
        }
      }
    }
  });
  return { touched: [...touched].filter((id) => !gone.has(id)), records, skipped };
}

// Containers laid out as rows or a treemap are written where their layout
// puts them after the agent's edits, in the same transaction (the writer
// makes the change, so it settles it: src/canvas/container.ts); what was
// written, by node. Lines are taken as stored: a bound line's ends follow
// its blocks on read anyway.
function settleLayouts(doc: Y.Doc): ReadonlyMap<string, Fields> {
  const nodes = readNodes(doc);
  const patches = containerLayoutPatches(nodes, frameTree(nodes));
  for (const [id, patch] of patches) writeNodeFields(doc, id, patch);
  return patches;
}

// What a rollback could not undo: an element someone changed since the
// edit, or a new element something was put in, on or attached to since, or
// that something refers to.
export interface RollbackConflict {
  // The edit.
  index: number;
  id: string;
  // The element's name, for the message.
  name: string;
  reason: "changed" | "used";
  // What refers to it («ссылка «Airflow»», «участник «Банк»», «переход на
  // лист»: src/canvas/refs.ts), when that is why it stays.
  by?: string;
}

export interface RollbackResult {
  // The edits undone completely (newest first).
  reverted: number[];
  conflicts: RollbackConflict[];
  // What is left of the other edits (to try again later).
  left: EditRecord[];
}

function nameOf(get: (key: string) => unknown): string {
  const type = get("type");
  const words = get("text");
  return short(
    (typeof words === "string" && words.trim().split("\n")[0]) ||
      (typeof type === "string" && ADDED_NAMES[type]) ||
      (type === "line" ? "связь" : "элемент"),
  );
}

// Undoes edits from their records, newest first, in one transaction, without
// undoing anyone's work since: a field goes back only while it is as the
// edit left it; a new element goes only while it is as the edit made it and
// nothing hangs on it (what the same rollback removed first does not count);
// a deleted element comes back unless it is back already. An edit counts as
// undone only when all it did is; what is left of it stays in `left`.
export function rollbackEdits(doc: Y.Doc, records: readonly EditRecord[]): RollbackResult {
  const map = doc.getMap<Y.Map<unknown>>(NODES);
  const order = doc.getArray<string>(ORDER);
  const result: RollbackResult = { reverted: [], conflicts: [], left: [] };
  // Something is put in, on or attached to the element…
  const attached = (id: string) =>
    [...map.entries()].some(
      ([other, node]) =>
        other !== id && node instanceof Y.Map && refsOf((key) => node.get(key)).includes(id),
    );
  // …or refers to it, as the canvas asks before deleting it (a reference
  // copy, a participant, a link to its sheet: src/canvas/refs.ts). The page
  // is read once; what the rollback changes on the way is read again.
  const nodes = readNodes(doc);
  const tree = frameTree(nodes);
  const changing = new Set(
    records.flatMap((record) =>
      record.changes.filter((change) => change.kind !== "add").map((change) => change.id),
    ),
  );
  const referrer = (id: string): string | undefined => {
    const now = nodes.filter((node) => !changing.has(node.id) && map.has(node.id));
    for (const other of changing) {
      const fields = map.get(other);
      const node =
        fields instanceof Y.Map ? parseNodeFields(other, (key) => fields.get(key)) : null;
      if (node) now.push(node);
    }
    const found = referrersOf(now, tree, new Set([id]), null)[0];
    if (!found) return undefined;
    return referrerLabel(found, now.find((node) => node.id === found.id)?.type === "line");
  };
  doc.transact(() => {
    for (const record of [...records].reverse()) {
      const left: NodeChange[] = [];
      const conflict = (
        change: NodeChange,
        reason: RollbackConflict["reason"],
        now: Fields,
        by?: string,
      ) => {
        left.push(change);
        result.conflicts.push({
          index: record.index,
          id: change.id,
          name: nameOf((key) => now[key]),
          reason,
          ...(by && { by }),
        });
      };
      // Deleted elements come back in their z-order (a frame before its content).
      const deleted = record.changes
        .filter((change) => change.kind === "delete")
        .sort((a, b) => a.index - b.index);
      for (const change of deleted) {
        if (map.has(change.id)) continue;
        map.set(change.id, new Y.Map(Object.entries(change.fields)));
        const at = change.index < 0 ? order.length : Math.min(change.index, order.length);
        order.insert(at, [change.id]);
      }
      for (const change of record.changes) {
        if (change.kind === "delete") continue;
        const node = map.get(change.id);
        // Deleted since: nothing of the edit is on the page.
        if (!(node instanceof Y.Map)) continue;
        const now = node.toJSON() as Fields;
        if (change.kind === "add") {
          if (!same(now, change.fields)) conflict(change, "changed", now);
          else if (attached(change.id)) conflict(change, "used", now);
          else {
            const by = referrer(change.id);
            if (by) conflict(change, "used", now, by);
            else deleteNode(doc, change.id);
          }
          continue;
        }
        const kept: typeof change.fields = {};
        for (const [key, { before, after }] of Object.entries(change.fields)) {
          if (!same(now[key], after)) kept[key] = { before, after };
          else if (before === undefined) node.delete(key);
          else node.set(key, before);
        }
        if (Object.keys(kept).length > 0) {
          conflict({ ...change, fields: kept }, "changed", node.toJSON() as Fields);
        }
      }
      if (left.length === 0) result.reverted.push(record.index);
      else result.left.unshift({ index: record.index, changes: left });
    }
    settleLayouts(doc);
  });
  return result;
}

// The edits to roll back with the picked ones (by index): those that hang on
// what the picked ones made — a line to a new block, a block put into a new
// frame — go too, or the new elements would have to stay.
export function withDependentEdits(
  records: readonly EditRecord[],
  picked: readonly number[],
): number[] {
  const chosen = new Set(picked);
  const refs = (change: NodeChange) =>
    change.kind === "add"
      ? refsOf((key) => change.fields[key])
      : change.kind === "set"
        ? refsOf((key) => change.fields[key]?.after)
        : [];
  let grew = true;
  while (grew) {
    grew = false;
    const made = new Set(
      records
        .filter((record) => chosen.has(record.index))
        .flatMap((record) => record.changes)
        .filter((change) => change.kind === "add")
        .map((change) => change.id),
    );
    for (const record of records) {
      if (chosen.has(record.index)) continue;
      if (record.changes.some((change) => refs(change).some((id) => made.has(id)))) {
        chosen.add(record.index);
        grew = true;
      }
    }
  }
  return [...chosen].sort((a, b) => a - b);
}

// What the last rollback did, for the result card.
export interface RollbackSummary {
  tried: number;
  reverted: number;
  conflicts: Pick<RollbackConflict, "name" | "reason" | "by">[];
}

// «Откатил 5 из 6 · «Nginx» не тронул: его изменили после ответа» (null:
// everything went back).
export function rollbackNote({ tried, reverted, conflicts }: RollbackSummary): string | null {
  if (conflicts.length === 0) return null;
  const listed = (values: readonly string[]) => {
    const list = [...new Set(values)];
    const shown = list.slice(0, 2).join(", ");
    return {
      text: list.length > 2 ? `${shown} и ещё ${list.length - 2}` : shown,
      many: list.length > 1,
    };
  };
  const names = (reason: RollbackConflict["reason"]) =>
    listed(conflicts.filter((c) => c.reason === reason).map((c) => `«${c.name}»`));
  const changed = names("changed");
  const used = names("used");
  // What refers to the elements left, when something does («его использует
  // ссылка «Airflow»»); else only that something is attached to them.
  const by = listed(conflicts.flatMap((c) => (c.reason === "used" && c.by ? [c.by] : [])));
  const attached = conflicts.some((c) => c.reason === "used" && !c.by);
  const users = by.text
    ? `${used.many ? "их" : "его"} ${by.many || attached ? "используют" : "использует"} ${by.text}${attached ? " и другие элементы" : ""}`
    : `к ${used.many ? "ним" : "нему"} привязали другие элементы`;
  return [
    `Откатил ${reverted} из ${tried}`,
    ...(changed.text
      ? [`${changed.text} не тронул: ${changed.many ? "их" : "его"} изменили после ответа`]
      : []),
    ...(used.text ? [`${used.text} оставил: ${users}`] : []),
  ].join(" · ");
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
  datamodel: "модель данных",
  container: "контейнер",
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
