import { nodeStyleSchema } from "@shared/schemas";
import * as Y from "yjs";
import { z } from "zod";
import {
  autoBundle,
  gatherSettings,
  isBundleBlock,
  memberOf,
  storedBundles,
} from "@/canvas/bundle";
import { dissolveBundle, gatherBundle, takeOutOfBundle } from "@/canvas/bundle-doc";
import {
  type ContainerPatch,
  canContain,
  containerLayoutPatches,
  MAX_CONTAINER_DEPTH,
  parseContainer,
  patchContainer,
  wrapPlan,
} from "@/canvas/container";
import { linkParticipants } from "@/canvas/convert";
import { diagramScale } from "@/canvas/diagram";
import {
  addNode,
  deleteNodes,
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
import { erFromModel, erWrite, layoutEr, parseEr } from "@/canvas/er-diagram";
import { parseErDdl, parseErMermaid } from "@/canvas/er-text";
import { frameTree, grownFrame } from "@/canvas/frames";
import { nodeBounds, snap } from "@/canvas/geometry";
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

// A container's settings as the agent writes them (src/canvas/container.ts
// `ContainerSettings`): its layout, what a treemap measures and its weight
// in its parent's treemap «Вручную», its zone, encryption at its border
// (its protocol, or none), its own colour and its border.
const containerSettings = z.object({
  layout: z.enum(["free", "rows", "treemap"]).optional(),
  measure: z.enum(["blocks", "edges", "manual"]).optional(),
  weight: z.number().finite().min(0).max(1e6).optional(),
  zone: z.enum(["none", "internet", "dmz", "internal"]).optional(),
  encryption: z.enum(["none", "TLS", "mTLS"]).optional(),
  color: z
    .string()
    .regex(/^#[\da-f]{6}$/i)
    .optional(),
  border: z.enum(["solid", "dashed", "none"]).optional(),
  fill: z.boolean().optional(),
});
export type AgentContainer = z.infer<typeof containerSettings>;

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
    // A frame's or container's id (or key) to move the block into; null:
    // onto the page.
    parent: ref.nullable().optional(),
    // A sequence diagram's scenario as Mermaid, a mind map's outline, a
    // data model as SQL or a Mermaid erDiagram.
    mermaid: z.string().max(20_000).optional(),
    outline: z.string().max(20_000).optional(),
    ddl: z.string().max(20_000).optional(),
    // A container's settings (what is given changes).
    container: containerSettings.optional(),
    // A line: the block whose bundle it joins; null: out of its bundle.
    bundle: ref.nullable().optional(),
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
    // A frame or a container (a frame added stands on the page).
    parent: ref.optional(),
    style: style.optional(),
    // A container's settings.
    container: containerSettings.optional(),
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
  // «В контейнер»: a new container round these blocks and containers (of
  // one level), as the canvas makes one (src/canvas/container.ts `wrapPlan`).
  z.object({
    op: z.literal("wrap"),
    key: ref,
    ids: z.array(ref).min(1).max(200),
    text: text.optional(),
    container: containerSettings.optional(),
  }),
  // A bundle of links at a block: these links (else the block's links in no
  // other bundle) gathered there as a bus or metro lanes; «none» takes it
  // apart. Only the route changes.
  z.object({
    op: z.literal("bundle"),
    block: ref,
    links: z.array(ref).max(200).optional(),
    mode: z.enum(["bus", "metro", "none"]).optional(),
  }),
]);
export type AgentEdit = z.infer<typeof agentEditSchema>;

// The key of the element an edit makes (an added element, a line, a
// wrapping container): its id comes from the answer's `ids`.
export function editKey(edit: AgentEdit): string | undefined {
  return edit.op === "add" || edit.op === "connect" || edit.op === "wrap" ? edit.key : undefined;
}

// What a container's settings in an edit change (src/canvas/container.ts
// `patchContainer` applies it: a colour given becomes the container's own).
export function containerPatch(settings: AgentContainer = {}): ContainerPatch {
  const { layout, measure, weight, zone, encryption, color, border, fill } = settings;
  return {
    ...(layout && { layout }),
    ...(measure && { treemapWeight: measure }),
    ...(weight !== undefined && { weight }),
    ...(zone && { zone }),
    ...(encryption && {
      encryption: encryption === "none" ? { on: false } : { on: true, protocol: encryption },
    }),
    ...(color && { color: color.toLowerCase() }),
    ...(border && { border }),
    ...(fill !== undefined && { fill }),
  };
}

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

// The elements an element hangs on: its frame or container, its line's ends
// and the block whose bundle the line is in, the element a sticker or
// callout is attached to.
function refsOf(get: (key: string) => unknown): string[] {
  return [
    get("parent"),
    field(get("startBinding"), "nodeId"),
    field(get("endBinding"), "nodeId"),
    get("type") === "line" ? get("bundle") : undefined,
    field(get("note"), "attached"),
    field(get("callout"), "target"),
  ].filter((ref): ref is string => typeof ref === "string");
}

// A frame or a container goes with its content, a block with the lines,
// stickers and callouts attached to it.
function withDependents(doc: Y.Doc, ids: ReadonlySet<string>): Set<string> {
  const doomed = new Set(ids);
  const nodes = readNodes(doc);
  let grew = true;
  while (grew) {
    grew = false;
    for (const node of nodes) {
      if (doomed.has(node.id)) continue;
      const inside = node.type !== "line" && node.parent && doomed.has(node.parent);
      const about =
        node.type === "sticker"
          ? node.note?.attached
          : node.type === "callout"
            ? node.callout?.target
            : undefined;
      const attached =
        (node.type === "line" &&
          [node.startBinding?.nodeId, node.endBinding?.nodeId].some(
            (end) => end && doomed.has(end),
          )) ||
        (about !== undefined && doomed.has(about));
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
// After each one touching a container or what is in one, laid-out
// containers are settled where their layout puts their children
// (src/canvas/container.ts), and a frame grows to keep what it put in it —
// a diagram's frame, as on the canvas, and the answer's own frames
// (`grownFrame`: a sheet of a format keeps its size); what that moved is
// part of the edit's record, so rolling it back puts it back.
export function writeEdits(
  doc: Y.Doc,
  edits: readonly AgentEdit[],
  ids: Record<string, string>,
  defaults: Partial<NodeStyle> = {},
  first = 0,
): WriteResult {
  const map = doc.getMap<Y.Map<unknown>>(NODES);
  const order = doc.getArray<string>(ORDER);
  const nodes = readNodes(doc);
  const resolve = resolver(nodes, ids);
  // New lines look like the page's lines.
  const pageLine = nodes.findLast((node) => node.type === "line");
  const lineStyle = pageLine ? { ...pageLine.style } : { ...defaults, ...LINE_DEFAULTS };
  const touched = new Set<string>();
  const gone = new Set<string>();
  const records: EditRecord[] = [];
  const skipped: WriteResult["skipped"] = [];
  // The frames this answer makes (its own frames and its diagrams' result
  // frames): they grow with whatever it puts in them.
  const made = Object.values(ids);
  const answerFrames = new Set([...made, ...made.map(resultFrameId)]);

  // --- reading the document as the edits leave it ---
  const live = (id: string | null | undefined): id is string =>
    !!id && !gone.has(id) && map.get(id) instanceof Y.Map;
  // The node as it is now (earlier edits may have added or changed it).
  const nodeAt = (id: string | null | undefined): StyledNode | null => {
    const fields = live(id) ? map.get(id) : undefined;
    return fields && id ? parseNodeFields(id, (key) => fields.get(key)) : null;
  };
  const typeOf = (id: string) => {
    const type = live(id) ? map.get(id)?.get("type") : undefined;
    return typeof type === "string" ? type : undefined;
  };
  const parentOf = (id: string) => {
    const parent = map.get(id)?.get("parent");
    return typeof parent === "string" && live(parent) ? parent : null;
  };
  // How many containers deep a node is (itself counted when one).
  const depthOf = (id: string): number => {
    let depth = 0;
    const seen = new Set<string>();
    for (let at: string | null = id; at && !seen.has(at); at = parentOf(at)) {
      seen.add(at);
      if (typeOf(at) === "container") depth++;
    }
    return depth;
  };
  // The outermost frame up a node's parents (a diagram's sheet).
  const sheetOf = (id: string): string | null => {
    let sheet: string | null = null;
    const seen = new Set<string>();
    for (let at: string | null = id; at && !seen.has(at); at = parentOf(at)) {
      seen.add(at);
      if (typeOf(at) === "frame") sheet = at;
    }
    return sheet;
  };
  // Whether a laid-out container is on the page («Ряды», «Тримап»).
  const laidOut = () =>
    [...map.values()].some(
      (node) =>
        node instanceof Y.Map &&
        node.get("type") === "container" &&
        parseContainer(node.get("container")).layout !== "free",
    );
  let settling = laidOut();
  // The bundles as stored, read again after an edit that changes them.
  let bundleCache: ReturnType<typeof storedBundles> | null = null;
  const bundles = () => {
    bundleCache ??= storedBundles(readNodes(doc));
    return bundleCache;
  };
  // Lines in a bundle and blocks with bundle settings: what a bundle edit
  // (or a deletion tidying bundles) may change besides its own elements.
  const bundled = () =>
    [...map.entries()].flatMap(([id, node]) =>
      node instanceof Y.Map && node.has("bundle") && !gone.has(id) ? [id] : [],
    );

  // --- what an edit did, for its record ---
  const snapshot = (list: Iterable<string>) =>
    new Map([...list].map((id) => [id, fieldsOf(map, id)] as const));
  // The fields that changed since `before` on the elements still there.
  const changesSince = (before: ReadonlyMap<string, Fields | null>): NodeChange[] =>
    [...before].flatMap(([id, was]): NodeChange[] => {
      const now = was ? fieldsOf(map, id) : null;
      if (!was || !now) return [];
      const fields: Record<string, { before: unknown; after: unknown }> = {};
      for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
        if (!same(was[key], now[key])) fields[key] = { before: was[key], after: now[key] };
      }
      return Object.keys(fields).length > 0 ? [{ kind: "set", id, fields }] : [];
    });
  // A field change joins the edit's own change of that element, if any.
  const noteField = (changes: NodeChange[], id: string, key: string, before: unknown) => {
    const after = fieldsOf(map, id)?.[key];
    const own = changes.find((change) => change.id === id && change.kind !== "delete");
    if (own?.kind === "add") {
      own.fields = fieldsOf(map, id) ?? own.fields;
      return;
    }
    if (own?.kind === "set") {
      const field = own.fields[key];
      if (field) field.after = after;
      else own.fields[key] = { before, after };
      return;
    }
    changes.push({ kind: "set", id, fields: { [key]: { before, after } } });
  };
  // The frame holding `id` grown to keep it (see above).
  const grow = (id: string, changes: NodeChange[]) => {
    const node = nodeAt(id);
    if (!node || node.type === "line") return;
    const holder = nodeAt(node.parent);
    if (holder?.type !== "frame") return;
    if (!DIAGRAMS.has(node.type) && !answerFrames.has(holder.id)) return;
    const size = grownFrame(holder, nodeBounds(node));
    if (!size) return;
    const was = fieldsOf(map, holder.id) ?? {};
    writeNodeFields(doc, holder.id, size);
    noteField(changes, holder.id, "width", was.width);
    noteField(changes, holder.id, "height", was.height);
    touched.add(holder.id);
  };
  // Laid-out containers written where their layout puts their children.
  const settle = (changes: NodeChange[]) => {
    const now = readNodes(doc);
    for (const [id, patch] of containerLayoutPatches(now, frameTree(now))) {
      const was = fieldsOf(map, id) ?? {};
      writeNodeFields(doc, id, patch);
      for (const key of Object.keys(patch)) noteField(changes, id, key, was[key]);
    }
  };
  // Whether an element is a container or in one (what may move a layout:
  // its rows, its tiles, a treemap's weights).
  const contained = (id: string | null | undefined) => !!id && depthOf(id) > 0;
  // The edit's record; `layout`: it touched a container or what is in one,
  // so the layouts are settled first (only then: it reads the whole page).
  const record = (index: number, changes: NodeChange[], layout = false) => {
    if (settling && layout) settle(changes);
    records.push({ index: first + index, changes });
  };
  // Whether a new element of `type` may go into `holder`: a frame takes any
  // (but a frame), a container blocks and containers, four deep at most.
  const holds = (holder: string, type: string): boolean => {
    const kind = typeOf(holder);
    if (kind === "frame") return type !== "frame";
    if (kind !== "container" || !CONTAINABLE.has(type)) return false;
    return depthOf(holder) + (type === "container" ? 1 : 0) <= MAX_CONTAINER_DEPTH;
  };

  // Writes one edit; returns why it was not written (null: it was).
  const write = (edit: AgentEdit): SkipReason | null => {
    const index = records.length;
    if (edit.op === "set") {
      const id = resolve(edit.id);
      const node = nodeAt(id);
      if (!id || !node) return "missing";
      const er =
        node.type === "datamodel" && (edit.mermaid !== undefined || edit.ddl !== undefined)
          ? edit.ddl !== undefined
            ? parseErDdl(edit.ddl, node.er ?? parseEr(null), erIds(id))
            : parseErMermaid(edit.mermaid ?? "", node.er ?? parseEr(null), erIds(id))
          : null;
      if (er && er.errors.length > 0) return "invalid";
      // Into a frame or a container (a frame stays on the page, a sticker
      // over everything), or onto the page; checked before anything is
      // written.
      const moves =
        edit.parent !== undefined &&
        node.type !== "line" &&
        node.type !== "frame" &&
        node.type !== "sticker";
      const parent = moves && typeof edit.parent === "string" ? resolve(edit.parent) : null;
      if (moves && edit.parent !== null) {
        if (!live(parent)) return "missing";
        const now = readNodes(doc);
        const byId = new Map(now.map((item) => [item.id, item]));
        if (!canContain(byId, frameTree(now), parent, [id])) return "invalid";
      }
      // A line into the bundle of a block it ends on (there already).
      const joins = node.type === "line" && typeof edit.bundle === "string";
      const block = joins && edit.bundle ? resolve(edit.bundle) : null;
      if (joins) {
        const ends = [node.startBinding?.nodeId, node.endBinding?.nodeId] as const;
        if (!block || !bundles().has(block) || memberOf(block, ...ends, typeOf) !== block)
          return "invalid";
      }
      const watched = snapshot([
        id,
        ...(node.type === "line" && edit.bundle !== undefined ? bundled() : []),
      ]);
      // In a container before, or after (moved into one).
      const laidIn = contained(id);
      if (node.type !== "line") {
        const geometry: Record<string, unknown> = {};
        if (edit.x !== undefined) geometry.x = snap(edit.x);
        if (edit.y !== undefined) geometry.y = snap(edit.y);
        if (edit.width !== undefined) geometry.width = Math.max(16, snap(edit.width));
        if (edit.height !== undefined) geometry.height = Math.max(16, snap(edit.height));
        if (moves) geometry.parent = parent;
        writeNodeFields(doc, id, geometry);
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
      // Tables and columns keep their ids, places and widths by name.
      if (er && node.type === "datamodel") {
        const now = nodeAt(id);
        const at = now && now.type !== "line" ? now : node;
        writeNodeFields(doc, id, erWrite(er.settings, at, diagramScale(node)));
      }
      if (edit.container && node.type === "container") {
        const settings = patchContainer(
          node.container ?? parseContainer(null),
          containerPatch(edit.container),
        );
        writeNodeFields(doc, id, { container: settings });
        settling ||= settings.layout !== "free";
      }
      if (node.type === "line" && edit.bundle === null) takeOutOfBundle(doc, [id]);
      if (block) {
        const blockNode = nodeAt(block);
        const stored = blockNode?.type !== "line" ? blockNode?.bundle : undefined;
        gatherBundle(doc, block, [id], gatherSettings(bundles().get(block), stored));
      }
      if (node.type === "line" && edit.bundle !== undefined) bundleCache = null;
      if (edit.text !== undefined) {
        const words = node.type === "frame" ? edit.text.replace(/\s+/g, " ").trim() : edit.text;
        if (node.rich) updateNodeRich(doc, id, null, words);
        else writeNodeFields(doc, id, { text: words });
      }
      const changes = changesSince(watched);
      if (changes.length === 0) changes.push({ kind: "set", id, fields: {} });
      grow(id, changes);
      record(index, changes, laidIn || contained(id));
      touched.add(id);
      return null;
    }
    if (edit.op === "add") return add(edit, index);
    if (edit.op === "connect") {
      const from = resolve(edit.from);
      const to = resolve(edit.to);
      const a = nodeAt(from);
      const b = nodeAt(to);
      const id = edit.key ? ids[edit.key] : crypto.randomUUID();
      if (!from || !to || !a || !b || a.type === "line" || b.type === "line") return "missing";
      if (from === to || !id || a.type === "sticker" || b.type === "sticker") return "invalid";
      if (map.has(id)) return "taken";
      // It joins a bundle there that collects new links (bundle.ts).
      const bundle = autoBundle(from, to, bundles(), (other) =>
        other === id ? "line" : typeOf(other),
      );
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
          ...(bundle && { bundle }),
          text: edit.text ?? "",
          style: { ...lineStyle, ...edit.style },
        },
        id,
      );
      if (bundle) bundleCache = null;
      // (A treemap may be measured by its links.)
      record(
        index,
        [{ kind: "add", id, fields: fieldsOf(map, id) ?? {} }],
        contained(from) || contained(to),
      );
      touched.add(id);
      return null;
    }
    if (edit.op === "delete") {
      const id = resolve(edit.id);
      if (!live(id)) return "missing";
      const doomed = withDependents(doc, new Set([id]));
      const places = order.toArray();
      // Bundles left with one link are taken apart with it (doc.ts
      // `tidyBundles`): those changes are the edit's too.
      const watched = snapshot(bundled().filter((other) => !doomed.has(other)));
      const changes: NodeChange[] = [...doomed].map((victim) => ({
        kind: "delete",
        id: victim,
        fields: fieldsOf(map, victim) ?? {},
        index: places.indexOf(victim),
      }));
      // Whether it takes something out of a container (or a link a
      // treemap may be measured by), read before it goes.
      const laidIn = [...doomed].some(
        (victim) =>
          contained(victim) ||
          ["startBinding", "endBinding"].some((end) =>
            contained(field(map.get(victim)?.get(end), "nodeId") as string | undefined),
          ),
      );
      deleteNodes(doc, doomed);
      for (const victim of doomed) gone.add(victim);
      bundleCache = null;
      record(index, [...changes, ...changesSince(watched)], laidIn);
      return null;
    }
    if (edit.op === "wrap") return wrap(edit, index);
    return bundle(edit, index);
  };

  // A new element: a sticker, a frame (on the page), a diagram (on its
  // sheet, or a result frame of its own), a block or a container.
  const add = (edit: Extract<AgentEdit, { op: "add" }>, index: number): SkipReason | null => {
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
      const about = nodeAt(target);
      const note: StickerNote = {
        color: edit.color ?? "yellow",
        size: "m",
        agent: true,
        at: new Date().toISOString(),
        ...(target && about && about.type !== "line" && { attached: target }),
      };
      addNode(doc, { type: "sticker", ...box, note, text: edit.text ?? "" }, id);
      record(index, [{ kind: "add", id, fields: fieldsOf(map, id) ?? {} }]);
      touched.add(id);
      return null;
    }
    const named = edit.parent !== undefined ? resolve(edit.parent) : null;
    // Text diagrams are self-contained objects on a sheet: the frame named
    // (a container's sheet when a container is named), else a result frame
    // of their own.
    if (DIAGRAMS.has(edit.type)) {
      let parent = live(named) ? sheetOf(named) : null;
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
          edit.ddl !== undefined ? parseDdl(edit.ddl) : parseMermaidEr(edit.mermaid ?? "erDiagram");
        if (parsed.errors.length > 0 || parsed.model.tables.length === 0) return null;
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
      const changes: NodeChange[] = [];
      let frame: string | null = null;
      if (!parent) {
        if (map.has(resultFrameId(id))) return "taken";
        const sheet = resultFrame(
          id,
          { ...at, width: content.width, height: content.height },
          edit.text?.trim() || name,
          readNodes(doc),
        );
        addNode(doc, sheet.node, sheet.id);
        parent = sheet.id;
        frame = sheet.id;
        at = sheet.origin;
        touched.add(sheet.id);
      }
      const diagram = edit.type as "sequence" | "mindmap" | "datamodel";
      addNode(doc, { type: diagram, ...at, ...content, parent, text: name }, id);
      // The diagram before its frame, so rolling this one edit back removes
      // the diagram first.
      changes.push({ kind: "add", id, fields: fieldsOf(map, id) ?? {} });
      if (frame) changes.push({ kind: "add", id: frame, fields: fieldsOf(map, frame) ?? {} });
      else grow(id, changes);
      record(index, changes);
      touched.add(id);
      return null;
    }
    // A frame is a sheet on the page; a block or a container goes into the
    // frame or container named, when that can take it.
    const type = edit.type === "shape" && !isShapeKind(edit.kind) ? "rect" : edit.type;
    let parent: string | null = null;
    if (edit.type !== "frame" && edit.parent !== undefined) {
      if (!live(named)) return "missing";
      if (!holds(named, type)) return "invalid";
      parent = named;
    }
    const kind = edit.type === "shape" && isShapeKind(edit.kind) ? edit.kind : undefined;
    const node: NewNode = {
      type,
      ...box,
      ...(kind && { kind }),
      ...(edit.type === "container" && {
        container: patchContainer(parseContainer(null), containerPatch(edit.container)),
      }),
      ...(parent && { parent }),
      text:
        edit.type === "frame" ? (edit.text ?? "").replace(/\s+/g, " ").trim() : (edit.text ?? ""),
      // Frames are sheets, like the ones the frame tool draws; containers
      // look as their settings say.
      style: {
        ...(edit.type === "frame" ? FRAME_STYLE : edit.type === "container" ? {} : defaults),
        ...edit.style,
      },
    };
    addNode(doc, node, id);
    if (edit.type === "container") settling ||= laidOut();
    const changes: NodeChange[] = [{ kind: "add", id, fields: fieldsOf(map, id) ?? {} }];
    grow(id, changes);
    record(index, changes, contained(id));
    touched.add(id);
    return null;
  };

  // «В контейнер»: a container round the blocks and containers named (one
  // level: their holder takes it), under the first of them in the z-order.
  const wrap = (edit: Extract<AgentEdit, { op: "wrap" }>, index: number): SkipReason | null => {
    const id = ids[edit.key];
    if (!id) return "invalid";
    if (map.has(id)) return "taken";
    const members = edit.ids.map(resolve);
    if (members.some((member) => !live(member))) return "missing";
    const now = readNodes(doc);
    const plan = wrapPlan(now, frameTree(now), members as string[]);
    if (!plan || "notice" in plan) return "invalid";
    const watched = snapshot(plan.members);
    addNode(
      doc,
      {
        type: "container",
        ...plan.box,
        parent: plan.parent,
        container: patchContainer(parseContainer(null), containerPatch(edit.container)),
        text: edit.text ?? "Контейнер",
      },
      id,
    );
    for (const member of plan.members) {
      const grouped = map.get(member)?.get("groups");
      writeNodeFields(doc, member, {
        parent: id,
        ...(Array.isArray(grouped) && grouped.length > 0 && { groups: [] }),
      });
    }
    const listed = order.toArray();
    const at = listed.findIndex((entry) => plan.members.includes(entry));
    if (at >= 0 && listed.at(-1) === id) {
      order.delete(listed.length - 1, 1);
      order.insert(at, [id]);
    }
    settling ||= laidOut();
    // The members back first, so rolling it back can then remove the
    // container (nothing is in it any more).
    const changes = [
      ...changesSince(watched),
      { kind: "add" as const, id, fields: fieldsOf(map, id) ?? {} },
    ];
    grow(id, changes);
    record(index, changes, true);
    touched.add(id);
    for (const member of plan.members) touched.add(member);
    return null;
  };

  // A bundle at a block: links gathered as a bus or metro lanes (its
  // settings kept, the mode given), or taken apart («none»).
  const bundle = (edit: Extract<AgentEdit, { op: "bundle" }>, index: number): SkipReason | null => {
    const block = resolve(edit.block);
    const node = nodeAt(block);
    if (!block || !node) return "missing";
    if (!isBundleBlock(node.type) || node.type === "line") return "invalid";
    const current = bundles().get(block);
    if (edit.mode === "none") {
      if (!current && !node.bundle) return "invalid";
      const watched = snapshot([block, ...bundled()]);
      dissolveBundle(doc, block);
      bundleCache = null;
      record(index, changesSince(watched));
      touched.add(block);
      return null;
    }
    const ends = (line: StyledNode) =>
      line.type === "line" ? ([line.startBinding?.nodeId, line.endBinding?.nodeId] as const) : null;
    let links: string[];
    if (edit.links) {
      const named = edit.links.map(resolve);
      const lines = named.map(nodeAt);
      if (lines.some((line) => !line)) return "missing";
      const valid = lines.every((line) => {
        const pair = line && ends(line);
        return pair !== null && memberOf(block, ...pair, typeOf) === block;
      });
      if (!valid) return "invalid";
      links = named as string[];
    } else {
      // The block's links in no other bundle.
      const others = new Set(
        [...bundles().values()].flatMap((other) => (other.block === block ? [] : other.members)),
      );
      links = readNodes(doc).flatMap((line) => {
        const pair = ends(line);
        return pair && !others.has(line.id) && memberOf(block, ...pair, typeOf) === block
          ? [line.id]
          : [];
      });
    }
    const members = new Set([...(current?.members ?? []), ...links]);
    if (members.size < 2) return "invalid";
    const settings = gatherSettings(current, node.bundle, edit.mode ? { mode: edit.mode } : {});
    const watched = snapshot([block, ...bundled(), ...links]);
    gatherBundle(doc, block, links, settings);
    bundleCache = null;
    record(index, changesSince(watched));
    touched.add(block);
    for (const link of members) touched.add(link);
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

// The diagrams laid out from text (they stand on a sheet).
const DIAGRAMS: ReadonlySet<string> = new Set(["sequence", "mindmap", "datamodel"]);
// What a container takes in (src/canvas/container.ts `containable`).
const CONTAINABLE: ReadonlySet<string> = new Set(["rect", "ellipse", "shape", "container"]);

// New ids for the tables and columns a data model's text brings in (the
// ones it keeps keep theirs).
function erIds(id: string): () => string {
  let serial = 0;
  return () => `${id.slice(0, 70)}:er:${++serial}:${crypto.randomUUID().slice(0, 8)}`;
}

// Containers laid out as rows or a treemap are written where their layout
// puts them after a rollback, in its transaction (the writer makes the
// change, so it settles it: src/canvas/container.ts). Lines are taken as
// stored: a bound line's ends follow its blocks on read anyway.
function settleLayouts(doc: Y.Doc): void {
  const nodes = readNodes(doc);
  const patches = containerLayoutPatches(nodes, frameTree(nodes));
  for (const [id, patch] of patches) writeNodeFields(doc, id, patch);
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
            // (A bundle it leaves with one link is taken apart with it.)
            else deleteNodes(doc, [change.id]);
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
    if (edit.op === "add" || edit.op === "wrap")
      added.set(proposal.ids[edit.key] ?? "", edit.text?.trim() || "");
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
          ...(edit.parent !== undefined ? ["перенос"] : []),
          ...(edit.mermaid !== undefined || edit.ddl !== undefined ? ["сценарий"] : []),
          ...(edit.outline !== undefined ? ["конспект"] : []),
          ...(edit.container ? ["настройки"] : []),
          ...(edit.bundle === null ? ["из пучка"] : edit.bundle ? ["в пучок"] : []),
        ];
        return { op: "set", name: nameOf(edit.id), detail: changes.join(", ") || "без изменений" };
      }
      case "wrap":
        return {
          op: "wrap",
          name: short(edit.text?.trim() || "Контейнер"),
          detail: `в контейнер: ${edit.ids.length}`,
        };
      case "bundle":
        return {
          op: "bundle",
          name: nameOf(edit.block),
          detail:
            edit.mode === "none"
              ? "разобрать пучок"
              : `пучок: ${edit.mode === "metro" ? "метро" : "шина"}`,
        };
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
