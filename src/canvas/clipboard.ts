// Clipboard format for canvas nodes. Copies go to the system clipboard under a
// custom type (so they paste across pages, tabs and projects) and as plain
// text (the labels) for other apps. Pasted data is untrusted and re-validated.
// A copy says which page schema its nodes follow (shared/page-schema.ts): an
// older one (a tab not reloaded since) is converted when pasted, a newer one
// is refused.
import { migrateNodes } from "@shared/page-doc";
import { PAGE_SCHEMA } from "@shared/page-schema";
import type { RawNode } from "@shared/preview";
import { type NewNode, parseNodeFields, type StyledNode } from "./doc";
import { type Binding, type Box, GRID, moveNode, nodeBounds } from "./geometry";
import { unionBounds } from "./selection";
import type { StickerNote } from "./sticker";

export const CLIPBOARD_TYPE = "application/x-scribble+json";
const VERSION = 1;
// More than this in one paste is not a copy from our canvas.
const MAX_NODES = 500;

// Why a copy made by a newer scribble is not pasted.
export const NEWER_CLIPBOARD = "Скопировано в более новой версии scribble — обновите страницу";

export function serializeNodes(nodes: readonly StyledNode[]): string {
  return JSON.stringify({
    scribble: VERSION,
    // The page schema the nodes follow (none before schemas: 0).
    schema: PAGE_SCHEMA,
    // Flat fields, the same layout as a node's Y.Map, plus the original id
    // (`ref`) so connectors copied with their shapes can be re-attached.
    nodes: nodes.map(({ id, style, ...node }) => ({
      ...node,
      ...style,
      ...(node.type !== "line" && node.ref && { blockRef: node.ref }),
      ref: id,
    })),
  });
}

export function clipboardText(nodes: readonly StyledNode[]): string {
  return nodes
    .map((node) => node.text)
    .filter((text) => text.trim() !== "")
    .join("\n");
}

// What a paste brings: the copied nodes (none when it is not ours), or
// `newer` — copied in a newer scribble, whose nodes this one may misread:
// nothing is pasted.
export interface Pasted {
  nodes: StyledNode[];
  newer: boolean;
}

export function readClipboard(data: string): Pasted {
  const none = { nodes: [], newer: false };
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return none;
  }
  if (typeof payload !== "object" || payload === null) {
    return none;
  }
  const { scribble, schema, nodes } = payload as {
    scribble?: unknown;
    schema?: unknown;
    nodes?: unknown;
  };
  if (scribble !== VERSION || !Array.isArray(nodes)) {
    return none;
  }
  // Copies made before schemas say none.
  const from = typeof schema === "number" && Number.isInteger(schema) && schema > 0 ? schema : 0;
  if (from > PAGE_SCHEMA) {
    return { nodes: [], newer: true };
  }
  // Each with its original id (or one of its own), once.
  const seen = new Set<string>();
  const raw = nodes.slice(0, MAX_NODES).flatMap((value, index): RawNode[] => {
    if (typeof value !== "object" || value === null) {
      return [];
    }
    const { ref, blockRef, ...fields } = value as Record<string, unknown>;
    if (typeof blockRef === "string") fields.ref = blockRef;
    const id =
      typeof ref === "string" && ref.length > 0 && ref.length <= 100 && !seen.has(ref)
        ? ref
        : `clip-${index}`;
    seen.add(id);
    return [{ ...fields, id }];
  });
  // Copied from a page of an older schema: converted as the page would be.
  return {
    nodes: migrateNodes(raw, from).flatMap((fields) => {
      const node = parseNodeFields(String(fields.id), (key) => fields[key]);
      return node ? [node] : [];
    }),
    newer: false,
  };
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

// Where copies land: `step` grid cells down-right of the originals (repeated
// pastes cascade), or centred in the viewport when the originals are out of view.
// A node to add, remembering which node it was copied from.
export type Copy = NewNode & { sourceId: string };

export function placeCopies(nodes: readonly StyledNode[], viewport: Box, step: number): Copy[] {
  if (nodes.length === 0) {
    return [];
  }
  const bounds = nodes.map(nodeBounds);
  const left = Math.min(...bounds.map((b) => b.x));
  const top = Math.min(...bounds.map((b) => b.y));
  const right = Math.max(...bounds.map((b) => b.x + b.width));
  const bottom = Math.max(...bounds.map((b) => b.y + b.height));
  const group = { x: left, y: top, width: right - left, height: bottom - top };
  const [dx, dy] = intersects(group, viewport)
    ? [GRID * step, GRID * step]
    : [
        viewport.x + (viewport.width - group.width) / 2 - left,
        viewport.y + (viewport.height - group.height) / 2 - top,
      ];
  return nodes.map((node) => {
    const { id, ...moved } = moveNode(node, dx, dy);
    return { ...moved, sourceId: id };
  });
}

// The gap kept round a frame copy (room for the frame name above it, too).
export const BESIDE_GAP = GRID * 4;

// Where a duplicated frame lands: right next to the originals, or right
// below them when that spot is taken, or else whichever free spot further
// along is nearer — the copy kept `BESIDE_GAP` away from `obstacles` (the
// nodes around it on the same level).
export function placeBeside(nodes: readonly StyledNode[], obstacles: readonly Box[]): Copy[] {
  const group = unionBounds(nodes.map(nodeBounds));
  if (!group) {
    return [];
  }
  const gap = BESIDE_GAP;
  const blocking = (box: Box) =>
    obstacles.filter((o) =>
      intersects(box, {
        x: o.x - gap,
        y: o.y - gap,
        width: o.width + 2 * gap,
        height: o.height + 2 * gap,
      }),
    );
  // Slides the copy along one axis until nothing is in the way.
  const slide = (axis: "x" | "y") => {
    const size = axis === "x" ? group.width : group.height;
    let at = (axis === "x" ? group.x : group.y) + size + gap;
    for (;;) {
      const box = { ...group, [axis]: at };
      const hits = blocking(box);
      if (hits.length === 0) {
        // On the grid, never closer than the gap.
        return Math.ceil((at - (axis === "x" ? group.x : group.y)) / GRID) * GRID;
      }
      at = Math.max(...hits.map((o) => (axis === "x" ? o.x + o.width : o.y + o.height))) + gap;
    }
  };
  // How much further each goes than the spot right next to the originals.
  const right = slide("x");
  const down = slide("y");
  const [dx, dy] = right - group.width <= down - group.height ? [right, 0] : [0, down];
  return nodes.map((node) => {
    const { id, ...moved } = moveNode(node, dx, dy);
    return { ...moved, sourceId: id };
  });
}

// New ids for copies; a connector end attached to a shape copied along now
// attaches to that shape's copy, an end attached to anything else is let go
// (its coordinates already are where it was drawn). A reference (a block's,
// a participant's) to a block copied along refers to its copy; to a block
// `present` on the page, to it; to anything else (copied from another page)
// it is let go: the block keeps what it showed, the participant its name.
export function assignCopyIds(
  copies: readonly Copy[],
  newId: () => string = () => crypto.randomUUID(),
  present: (id: string) => boolean = () => true,
): { id: string; node: NewNode }[] {
  const ids = new Map(copies.map((copy) => [copy.sourceId, newId()]));
  const remap = (binding: Binding | null | undefined) => {
    const id = binding && ids.get(binding.nodeId);
    return id && binding ? { ...binding, nodeId: id } : null;
  };
  // A reference's new target (undefined: let go).
  const target = (ref: string | undefined) =>
    ref === undefined ? undefined : (ids.get(ref) ?? (present(ref) ? ref : undefined));
  // A sticker copied with its element is attached to the element's copy;
  // copied alone, it is attached to nothing.
  const attach = (note: StickerNote) => {
    const { attached, ...rest } = note;
    const to = attached && ids.get(attached);
    return to ? { ...rest, attached: to } : rest;
  };
  // A copied link stays in its bundle when the block it gathers at is at one
  // of the copy's ends (copied along: its copy's bundle); otherwise it is a
  // line of its own.
  const line = (node: NewNode & { type: "line" }): NewNode => {
    const startBinding = remap(node.startBinding);
    const endBinding = remap(node.endBinding);
    const { bundle, ...rest } = node;
    const block = bundle && ids.get(bundle);
    const kept = block && [startBinding?.nodeId, endBinding?.nodeId].includes(block);
    return { ...rest, startBinding, endBinding, ...(kept && { bundle: block }) };
  };
  return copies.map(({ sourceId, ...node }) => ({
    id: ids.get(sourceId) as string,
    node:
      node.type === "line"
        ? line(node)
        : node.type === "sticker" && node.note
          ? { ...node, note: attach(node.note) }
          : // Inside a copied frame: in its copy. Otherwise the frame it was in
            // is kept (the editor checks it still holds the copy).
            {
              ...withoutRef(node),
              ...(target(node.ref) && { ref: target(node.ref) }),
              ...(node.type === "sequence" &&
                node.sequence && {
                  sequence: {
                    ...node.sequence,
                    participants: node.sequence.participants.map(({ ref, ...participant }) => {
                      // Another page's block (participant-links.ts): the link
                      // names its page, so it holds wherever the copy goes.
                      if (ref && participant.refPage) return { ...participant, ref };
                      const to = target(ref);
                      return to ? { ...participant, ref: to } : participant;
                    }),
                  },
                }),
              ...(node.parent && ids.has(node.parent) && { parent: ids.get(node.parent) }),
            },
  }));
}

// A block's fields without its reference (put back by the caller when kept).
function withoutRef<T extends { ref?: string }>(node: T): Omit<T, "ref"> {
  const { ref: _ref, ...own } = node;
  return own;
}
