import { COMPONENT_TYPES } from "@shared/component-master";
import { isUuid } from "@shared/schemas";
import * as Y from "yjs";
import { parseBadges, parseReplicas } from "./block-meta";
import { parsePorts } from "./block-ports";
import { isBundleBlock, memberOf, parseBundle, parseBundleLabel, parseBundleRef } from "./bundle";
import { calloutStyle, parseCallout } from "./callout";
import { parseContainer } from "./container";
import { parseDiagramRoom } from "./diagram";
import { parseEr } from "./er-diagram";
import { parseOrientation, parsePrintMargins, parseSheetFormat } from "./frames";
import {
  type Binding,
  type CanvasNode,
  type Channels,
  type GroupRef,
  type LineNode,
  type Point,
  type ShapeNode,
  SIDES,
  type Side,
} from "./geometry";
import { MAX_GROUP_DEPTH, MAX_GROUP_NAME } from "./groups";
import { parseIconLooks } from "./icon-look";
import { parseLegend } from "./legend";
import { parseMindmap } from "./mindmap";
import { MAX_BENDS } from "./polyline";
import { parseRef } from "./refs";
import { parseRich, type RichParagraph } from "./rich-text";
import { parseSequence } from "./sequence";
import { isShapeKind, type ShapeKind } from "./shapes";
import { parseLineSheetLink, parseSheetLink } from "./sheet-links";
import { parseFrameStamp } from "./stamp";
import { parseStep, parseSteps } from "./steps";
import { parseNote, stickerStyle } from "./sticker";
import { DEFAULT_STYLE, type NodeStyle, parseStyle, STYLE_KEYS } from "./style";
import { TEXT_LOOK } from "./text-element";

// Page document layout (shared by everyone on the page):
//   nodes: Y.Map<id, Y.Map<field, value>>  one Y.Map per shape, so concurrent
//                                          edits to different fields merge
//   order: Y.Array<id>                     z-order, last is on top
// A node's map holds its geometry (see geometry.ts) and style (style.ts) as
// flat fields.
export const NODES = "nodes";
export const ORDER = "order";

// `text` is the label's plain words ("" when none); blocks may also have
// `rich`, the same words with formatting (rich-text.ts), drawn instead.
export type StyledNode = CanvasNode & { style: NodeStyle; text: string; rich?: RichParagraph[] };
export type NewNode = (Omit<ShapeNode, "id"> | Omit<LineNode, "id">) & {
  style?: Partial<NodeStyle>;
  text?: string;
  rich?: RichParagraph[];
};

// Labels are short; the cap keeps a pasted novel from bloating the document.
export const MAX_TEXT_LENGTH = 5000;
const TEXT = "text";
const RICH = "rich";
export type GeometryPatch =
  | Partial<Omit<ShapeNode, "id" | "type">>
  | Partial<Omit<LineNode, "id" | "type">>;

function nodesMap(doc: Y.Doc) {
  return doc.getMap<Y.Map<unknown>>(NODES);
}

function orderArray(doc: Y.Doc) {
  return doc.getArray<string>(ORDER);
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

// Remote data is untrusted: anything malformed is skipped rather than drawn.
// Reads one node from untrusted fields (a remote Y.Map, a clipboard payload).
export function parseNodeFields(id: string, get: (key: string) => unknown): StyledNode | null {
  const geometry = parseGeometry(id, get);
  const text = get(TEXT);
  // Formatting is for blocks (not lines, not frame names).
  const rich =
    geometry && geometry.type !== "line" && geometry.type !== "frame" ? parseRich(get(RICH)) : null;
  return (
    geometry && {
      ...geometry,
      // A sticker's look comes from its note (its colour, its text size).
      style:
        geometry.type === "sticker"
          ? { ...parseStyle(get), ...stickerStyle(geometry.note ?? parseNote(null)) }
          : geometry.type === "callout"
            ? { ...parseStyle(get), ...calloutStyle(geometry.callout ?? parseCallout(null)) }
            : geometry.type === "text"
              ? { ...parseStyle(get), ...TEXT_LOOK }
              : parseStyle(get),
      text: typeof text === "string" ? text.slice(0, MAX_TEXT_LENGTH) : "",
      ...(rich && { rich }),
    }
  );
}

function parseNode(id: string, map: Y.Map<unknown>): StyledNode | null {
  return parseNodeFields(id, (key) => map.get(key));
}

// Bend points: an array of {x, y}; malformed entries are skipped.
function parsePoints(value: unknown): Point[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.slice(0, MAX_BENDS).flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) {
      return [];
    }
    const { x, y } = entry as { x?: unknown; y?: unknown };
    return finite(x) && finite(y) ? [{ x, y }] : [];
  });
}

function parseBinding(value: unknown): Binding | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { nodeId, side, order } = value as { nodeId?: unknown; side?: unknown; order?: unknown };
  if (typeof nodeId !== "string" || nodeId.length === 0 || nodeId.length > 100) {
    return null;
  }
  const binding: Binding = { nodeId, side: SIDES.includes(side as Side) ? (side as Side) : null };
  const port = (value as { port?: unknown }).port;
  return {
    ...binding,
    ...(finite(order) && { order }),
    ...(typeof port === "string" && port.length > 0 && port.length <= 100 && { port }),
  };
}

// At most this many icons per shape.
export const MAX_ICONS = 12;

// Asset ids (uuids), no repeats.
function parseIcons(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const ids = value.filter((id): id is string => typeof id === "string" && isUuid(id));
  return [...new Set(ids)].slice(0, MAX_ICONS);
}

// Fractions of the frame between two shapes; a little beyond it is fine
// (a run outside both shapes), far beyond is not.
function parseChannels(value: unknown): Channels | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { x, y } = value as { x?: unknown; y?: unknown };
  const clamp = (v: number) => Math.max(-4, Math.min(5, v));
  const channels: Channels = {
    ...(finite(x) && { x: clamp(x) }),
    ...(finite(y) && { y: clamp(y) }),
  };
  return channels.x === undefined && channels.y === undefined ? null : channels;
}

// Group chain: {id, name} entries, outermost first; malformed or repeated
// entries end it (a member keeps the groups it is surely in).
function parseGroups(value: unknown): GroupRef[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const chain: GroupRef[] = [];
  for (const entry of value.slice(0, MAX_GROUP_DEPTH)) {
    const { id, name } = (typeof entry === "object" && entry !== null ? entry : {}) as {
      id?: unknown;
      name?: unknown;
    };
    if (
      typeof id !== "string" ||
      id.length === 0 ||
      id.length > 100 ||
      chain.some((ref) => ref.id === id)
    ) {
      break;
    }
    chain.push({
      id,
      name: typeof name === "string" && name.trim() ? name.slice(0, MAX_GROUP_NAME) : "Группа",
    });
  }
  return chain;
}

function parseGeometry(id: string, get: (key: string) => unknown): CanvasNode | null {
  const node = parseShapeGeometry(id, get);
  const groups = node && parseGroups(get("groups"));
  return node && groups && groups.length > 0 ? { ...node, groups } : node;
}

function parseShapeGeometry(id: string, get: (key: string) => unknown): CanvasNode | null {
  const type = get("type");
  if (type === "line") {
    const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map(get);
    if (!(finite(x1) && finite(y1) && finite(x2) && finite(y2))) {
      return null;
    }
    const points = parsePoints(get("points"));
    const labelT = get("labelT");
    const labelOffset = get("labelOffset");
    const startBinding = parseBinding(get("startBinding"));
    const endBinding = parseBinding(get("endBinding"));
    const channels = parseChannels(get("channels"));
    const step = parseStep(get("step"));
    const link = parseLineSheetLink(get("link"));
    const bundle = parseBundleRef(get("bundle"));
    const bundleFree = !!bundle && get("bundleFree") === true;
    const bundleLabel = bundle ? parseBundleLabel(get("bundleLabel")) : null;
    return {
      id,
      type,
      x1,
      y1,
      x2,
      y2,
      ...(points.length > 0 && { points }),
      ...(startBinding && { startBinding }),
      ...(endBinding && { endBinding }),
      ...(finite(labelT) && { labelT: Math.max(0, Math.min(1, labelT)) }),
      ...(finite(labelOffset) && { labelOffset: Math.max(-1000, Math.min(1000, labelOffset)) }),
      ...(channels && { channels }),
      ...(step && { step }),
      ...(link && { link }),
      ...(bundle && { bundle }),
      ...(bundleFree && { bundleFree: true as const }),
      ...(bundleLabel && { bundleLabel }),
    };
  }
  if (
    type === "rect" ||
    type === "ellipse" ||
    type === "triangle" ||
    type === "shape" ||
    type === "frame" ||
    type === "sticker" ||
    type === "steps" ||
    type === "callout" ||
    type === "container" ||
    type === "sequence" ||
    type === "mindmap" ||
    type === "datamodel" ||
    type === "text"
  ) {
    const [x, y, width, height] = ["x", "y", "width", "height"].map(get);
    if (!(finite(x) && finite(y) && finite(width) && finite(height) && width > 0 && height > 0)) {
      return null;
    }
    const icons = parseIcons(get("icons"));
    const ports = type === "frame" ? [] : parsePorts(get("ports"));
    const replicas = type === "frame" ? null : parseReplicas(get("replicas"));
    const step = parseStep(get("step"));
    const sheetLink = parseSheetLink(get("link"));
    const ref = parseRef(get("ref"));
    const componentRef = parseRef(get("componentRef"));
    const bundle = isBundleBlock(type as string) ? parseBundle(get("bundle")) : null;
    const badges = type === "frame" ? null : parseBadges(get("badges"));
    const iconLooks = parseIconLooks(get("iconLooks"), icons);
    const parent = get("parent");
    const clip = get("clip");
    // A shape of a kind this version does not know is drawn as a rectangle.
    const kind = get("kind");
    const known = type !== "shape" || isShapeKind(kind);
    // Stickers sit on top of everything: no frame, no icons.
    if (type === "sticker") {
      return { id, type, x, y, width, height, note: parseNote(get("note")) };
    }
    // Words alone: a box, its holder and groups (text-element.ts).
    if (type === "text") {
      return {
        id,
        type,
        x,
        y,
        width,
        height,
        ...(get("autoWidth") === true && { autoWidth: true as const }),
        ...(typeof parent === "string" &&
          parent.length > 0 &&
          parent.length <= 100 &&
          parent !== id && { parent }),
      };
    }
    // A step list lies in its frame and draws itself.
    if (
      type === "steps" ||
      type === "callout" ||
      type === "container" ||
      type === "sequence" ||
      type === "mindmap" ||
      type === "datamodel"
    ) {
      return {
        id,
        type,
        x,
        y,
        width,
        height,
        ...(type === "steps" && { steps: parseSteps(get("steps")) }),
        ...(type === "callout" && { callout: parseCallout(get("callout")) }),
        ...(type === "container" && { container: parseContainer(get("container")) }),
        ...(type === "sequence" && { sequence: parseSequence(get("sequence")) }),
        ...(type === "mindmap" && { mindmap: parseMindmap(get("mindmap")) }),
        ...(type === "datamodel" && { er: parseEr(get("er")) }),
        ...((type === "sequence" || type === "mindmap" || type === "datamodel") &&
          parseDiagramRoom(get("room")) && { room: parseDiagramRoom(get("room")) ?? undefined }),
        ...(typeof parent === "string" && parent.length > 0 && parent.length <= 100 && { parent }),
      };
    }
    return {
      id,
      type: known ? type : "rect",
      ...(type === "shape" && known && { kind: kind as ShapeKind }),
      x,
      y,
      width,
      height,
      ...(icons.length > 0 && type !== "frame" && { icons }),
      ...(ports.length > 0 && { ports }),
      ...(replicas && { replicas }),
      ...(step && type !== "frame" && { step }),
      ...(sheetLink && type !== "frame" && { link: sheetLink }),
      ...(ref && ref !== id && type !== "frame" && { ref }),
      ...(componentRef && COMPONENT_TYPES.has(type as string) && { componentRef }),
      ...(bundle && { bundle }),
      ...(badges && { badges }),
      ...(Object.keys(iconLooks).length > 0 && type !== "frame" && { iconLooks }),
      ...(typeof parent === "string" &&
        parent.length > 0 &&
        parent.length <= 100 &&
        parent !== id && { parent }),
      ...(type === "frame" && typeof clip === "boolean" && { clip }),
      ...(type === "frame" && frameSheet(get)),
    };
  }
  return null;
}

// A frame's sheet: its format and orientation, print margins, whether its
// bounds are shown, its stamp and legend (frames.ts; absent when not set).
function frameSheet(get: (key: string) => unknown): Partial<ShapeNode> {
  const format = parseSheetFormat(get("format"));
  const orientation = parseOrientation(get("orientation"));
  const margins = parsePrintMargins(get("printMargins"));
  const stamp = parseFrameStamp(get("stamp"));
  const legend = parseLegend(get("legend"));
  return {
    ...(format !== "custom" && { format }),
    ...(orientation && { orientation }),
    ...(margins !== null && { printMargins: margins }),
    ...(get("sheetBounds") === true && { sheetBounds: true as const }),
    ...(stamp && { stamp }),
    ...(legend && { legend }),
  };
}

// Nodes in z-order. Nodes missing from `order` (concurrent edits) go on top
// instead of disappearing; order entries without a node are ignored, and a
// node listed twice (concurrent rewrites of the order, replicas converting a
// page at once: shared/page-schema.ts) is read where it comes first.
export function readNodes(doc: Y.Doc): StyledNode[] {
  return new NodeReader(doc).read();
}

// A Yjs type, as far as a NodeReader cares: what holds it.
interface YType {
  readonly parent: YType | null;
}

type ChangedType = Y.Transaction["changed"] extends Map<infer K, unknown> ? K : never;

// The ids of the nodes a transaction changed, added or removed (not the
// z-order alone): what laid-out containers settle after (container.ts
// layoutsTouched), and the only nodes the editor sizes to their content
// (editor.ts `fitDue`).
export function changedNodeIds(
  doc: Y.Doc,
  transaction: Pick<Y.Transaction, "changed">,
): Set<string> {
  const nodes = nodesMap(doc) as unknown as ChangedType;
  const ids = new Set<string>();
  for (const [type, keys] of transaction.changed) {
    if (type === nodes) {
      for (const key of keys) if (key !== null) ids.add(key);
      continue;
    }
    // A node's map, or something inside it: the key it has in `nodes`.
    for (let at: ChangedType | null = type; at; at = at.parent) {
      if (at.parent === nodes) {
        const key = at._item?.parentSub;
        if (key) ids.add(key);
        break;
      }
    }
  }
  return ids;
}

// Reads the nodes as readNodes does, again and again, parsing only the nodes
// whose maps changed since: an unchanged node keeps its object (so it
// compares equal by reference, and big pages are not parsed whole on every
// change), and the z-order is looked up again only when it or the set of
// nodes changed. It is told what each transaction changed (`forget`, from
// observeNodes). Within a transaction what it changed is not known yet:
// nodes are read afresh then, and nothing is kept.
export class NodeReader {
  private readonly doc: Y.Doc;
  private readonly parsed = new WeakMap<YType, StyledNode | null>();
  // The nodes' maps in z-order (null: to be looked up).
  private order: [string, Y.Map<unknown>][] | null = null;

  constructor(doc: Y.Doc) {
    this.doc = doc;
  }

  // Drops the changed types and what holds them (a node's map); the z-order
  // when nodes came, went or moved in it.
  forget(transaction: Pick<Y.Transaction, "changed">): void {
    const nodes: YType = nodesMap(this.doc);
    const order: YType = orderArray(this.doc);
    for (const type of transaction.changed.keys()) {
      if (type === nodes || type === order) {
        this.order = null;
      }
      for (let at: YType | null = type; at; at = at.parent) {
        this.parsed.delete(at);
      }
    }
  }

  read(): StyledNode[] {
    const fresh = this.doc._transaction !== null;
    const order = (!fresh && this.order) || this.lookUpOrder();
    if (!fresh) this.order = order;
    const result: StyledNode[] = [];
    for (const [id, map] of order) {
      let node = fresh ? undefined : this.parsed.get(map);
      if (node === undefined) {
        node = parseNode(id, map);
        if (!fresh) this.parsed.set(map, node);
      }
      if (node) {
        result.push(node);
      }
    }
    return result;
  }

  private lookUpOrder(): [string, Y.Map<unknown>][] {
    const nodes = nodesMap(this.doc);
    const seen = new Set<string>();
    const order: [string, Y.Map<unknown>][] = [];
    const add = (id: string) => {
      if (seen.has(id)) {
        return;
      }
      const map = nodes.get(id);
      if (map instanceof Y.Map) {
        seen.add(id);
        order.push([id, map]);
      }
    };
    for (const id of orderArray(this.doc).toArray()) {
      add(id);
    }
    for (const id of nodes.keys()) {
      add(id);
    }
    return order;
  }
}

export function addNode(doc: Y.Doc, node: NewNode, id: string = crypto.randomUUID()): string {
  const { style, text = "", ...geometry } = node;
  const fields = {
    ...geometry,
    ...DEFAULT_STYLE,
    ...style,
    [TEXT]: text.slice(0, MAX_TEXT_LENGTH),
  };
  doc.transact(() => {
    nodesMap(doc).set(id, new Y.Map<unknown>(Object.entries(fields)));
    orderArray(doc).push([id]);
  });
  return id;
}

// Writes only the fields that changed, so drags don't flood the document.
export function updateNode(doc: Y.Doc, id: string, patch: GeometryPatch): void {
  writeFields(doc, id, patch);
}

// What a scale writes back: the box, or a line's ends and bends (none for an
// orthogonal line: its route is computed — connectors.ts). Nothing else, so
// a drag from a snapshot taken at its start never puts back fields others
// (or the agent) changed meanwhile.
export function geometryOf(node: CanvasNode & { style?: Partial<NodeStyle> }): GeometryPatch {
  if (node.type !== "line") {
    const { x, y, width, height } = node;
    return { x, y, width, height };
  }
  return positionOf(node);
}

// What a move writes back: the position alone — a block's x/y, a line's ends
// and bends (as `geometryOf`), never a size or a line's bindings —, so a size
// someone else set while it moved stays. `axes`: only those the move is along
// (aligning, lanes); the other stays as others have it (a line's bends go
// whole).
export function positionOf(
  node: CanvasNode & { style?: Partial<NodeStyle> },
  axes: { x?: boolean; y?: boolean } = { x: true, y: true },
): GeometryPatch {
  const { x = false, y = false } = axes;
  if (node.type !== "line") {
    return { ...(x && { x: node.x }), ...(y && { y: node.y }) };
  }
  const { x1, y1, x2, y2, points } = node;
  return {
    ...(x && { x1, x2 }),
    ...(y && { y1, y2 }),
    ...((x || y) && points && node.style?.routing !== "orthogonal" && { points }),
  };
}

export function updateNodeStyle(doc: Y.Doc, id: string, patch: Partial<NodeStyle>): void {
  const known = Object.entries(patch).filter(([key]) =>
    STYLE_KEYS.includes(key as keyof NodeStyle),
  );
  writeFields(doc, id, Object.fromEntries(known));
}

export function updateNodeText(doc: Y.Doc, id: string, text: string): void {
  writeFields(doc, id, { [TEXT]: text.slice(0, MAX_TEXT_LENGTH) });
}

// A block's label with formatting (null: plain), with its plain words.
export function updateNodeRich(
  doc: Y.Doc,
  id: string,
  rich: RichParagraph[] | null,
  text: string,
): void {
  const map = nodesMap(doc).get(id);
  if (!(map instanceof Y.Map)) {
    return;
  }
  doc.transact(() => {
    if (map.get(TEXT) !== text.slice(0, MAX_TEXT_LENGTH)) {
      map.set(TEXT, text.slice(0, MAX_TEXT_LENGTH));
    }
    if (rich) {
      if (JSON.stringify(map.get(RICH)) !== JSON.stringify(rich)) map.set(RICH, rich);
    } else if (map.has(RICH)) {
      map.delete(RICH);
    }
  });
}

// Raw field writes (a block's form: type and kind together).
export function writeNodeFields(doc: Y.Doc, id: string, patch: Record<string, unknown>): void {
  writeFields(doc, id, patch);
}

function writeFields(doc: Y.Doc, id: string, patch: Record<string, unknown>): void {
  const map = nodesMap(doc).get(id);
  if (!(map instanceof Y.Map)) {
    return;
  }
  doc.transact(() => {
    for (const [key, value] of Object.entries(patch)) {
      // `undefined` takes the field away.
      if (value === undefined) {
        if (map.has(key)) map.delete(key);
      } else if (!sameValue(map.get(key), value)) {
        map.set(key, value);
      }
    }
  });
}

// Structured values (bends, bindings…) come as fresh copies on every pointer
// move: equal ones are not written again.
function sameValue(stored: unknown, value: unknown): boolean {
  return (
    stored === value ||
    (typeof stored === "object" &&
      stored !== null &&
      typeof value === "object" &&
      value !== null &&
      JSON.stringify(stored) === JSON.stringify(value))
  );
}

// Rewrites the z-order. Starting from the effective order (see readNodes) also
// drops stale entries; concurrent rewrites can leave duplicates, which
// readNodes ignores and the next rewrite removes.
export function setOrder(doc: Y.Doc, ids: readonly string[]): void {
  const order = orderArray(doc);
  doc.transact(() => {
    order.delete(0, order.length);
    order.insert(0, [...ids]);
  });
}

// The node and every z-order entry of it (replicas that added the same node
// at once — a page conversion: shared/page-schema.ts — list it twice).
// (Bundles it leaves alone stay as they are: `deleteNodes` tidies them.)
export function deleteNode(doc: Y.Doc, id: string): void {
  doc.transact(() => removeNodes(doc, new Set([id])));
}

// Nodes and every z-order entry of them, in one pass over the z-order; the
// bundles their lines leave with fewer than two links are taken apart in the
// same transaction (`tidyBundles`), once for the batch. What else goes with
// them (the lines on a deleted block) is the caller's to list.
export function deleteNodes(doc: Y.Doc, ids: Iterable<string>): void {
  const doomed = new Set(ids);
  if (doomed.size === 0) return;
  doc.transact(() => tidyBundles(doc, removeNodes(doc, doomed)));
}

// Removes the nodes and their z-order entries; returns the blocks whose
// bundles their lines were in.
function removeNodes(doc: Y.Doc, doomed: ReadonlySet<string>): Set<string> {
  const nodes = nodesMap(doc);
  const left = new Set<string>();
  for (const id of doomed) {
    const map = nodes.get(id);
    if (!(map instanceof Y.Map)) continue;
    const bundle = map.get("type") === "line" ? parseBundleRef(map.get("bundle")) : null;
    if (bundle) left.add(bundle);
    nodes.delete(id);
  }
  // Runs of entries go at once, from the end (the indices before stay put).
  const order = orderArray(doc);
  const listed = order.toArray();
  for (let end = listed.length - 1; end >= 0; end--) {
    if (!doomed.has(listed[end] as string)) continue;
    let start = end;
    while (start > 0 && doomed.has(listed[start - 1] as string)) start--;
    order.delete(start, end - start + 1);
    end = start;
  }
  return left;
}

// Takes apart the bundles at these blocks that have fewer than two links
// left (bundle.ts): the last link's `bundle` and the block's settings go,
// in the caller's transaction. Reads
// only the lines' bundle fields and ends, in one pass.
export function tidyBundles(doc: Y.Doc, blocks: ReadonlySet<string>): void {
  if (blocks.size === 0) return;
  const nodes = nodesMap(doc);
  const typeOf = (id: string) => {
    const type = nodes.get(id)?.get("type");
    return typeof type === "string" ? type : undefined;
  };
  const end = (value: unknown) => {
    const id = (value as { nodeId?: unknown } | null)?.nodeId;
    return typeof id === "string" ? id : null;
  };
  const naming = new Map<string, { maps: Y.Map<unknown>[]; links: number }>();
  for (const map of nodes.values()) {
    if (!(map instanceof Y.Map) || map.get("type") !== "line") continue;
    const block = parseBundleRef(map.get("bundle"));
    if (!block || !blocks.has(block)) continue;
    const entry = naming.get(block) ?? { maps: [], links: 0 };
    entry.maps.push(map);
    if (memberOf(block, end(map.get("startBinding")), end(map.get("endBinding")), typeOf)) {
      entry.links++;
    }
    naming.set(block, entry);
  }
  doc.transact(() => {
    for (const block of blocks) {
      const entry = naming.get(block);
      if (entry && entry.links >= 2) continue;
      for (const map of entry?.maps ?? []) {
        map.delete("bundle");
        if (map.has("bundleFree")) map.delete("bundleFree");
        if (map.has("bundleLabel")) map.delete("bundleLabel");
      }
      const settings = nodes.get(block);
      if (!(settings instanceof Y.Map) || !settings.has("bundle")) continue;
      settings.delete("bundle");
    }
  });
}

// Calls `listener` after any change to the canvas content; returns an unsubscribe.
// Once per transaction, however much of it changed (a new node changes both
// the nodes and the z-order), synchronously at the end of the outermost one,
// with that transaction (what it changed, for a NodeReader).
export function observeNodes(
  doc: Y.Doc,
  listener: (transaction: Y.Transaction) => void,
): () => void {
  const nodes = nodesMap(doc);
  const order = orderArray(doc);
  // Yjs lists every changed type's ancestors too: a field deep in a node
  // counts as a change of the nodes.
  const onTransaction = (transaction: Y.Transaction) => {
    const changed: ReadonlyMap<unknown, unknown> = transaction.changedParentTypes;
    if (changed.has(nodes) || changed.has(order)) {
      listener(transaction);
    }
  };
  doc.on("afterTransaction", onTransaction);
  return () => doc.off("afterTransaction", onTransaction);
}
