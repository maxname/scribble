// Clipboard format for canvas nodes. Copies go to the system clipboard under a
// custom type (so they paste across pages, tabs and projects) and as plain
// text (the labels) for other apps. Pasted data is untrusted and re-validated.
import { type NewNode, parseNodeFields, type StyledNode } from "./doc";
import { type Binding, type Box, GRID, moveNode, nodeBounds } from "./geometry";

export const CLIPBOARD_TYPE = "application/x-scribble+json";
const VERSION = 1;
// More than this in one paste is not a copy from our canvas.
const MAX_NODES = 500;

export function serializeNodes(nodes: readonly StyledNode[]): string {
  return JSON.stringify({
    scribble: VERSION,
    // Flat fields, the same layout as a node's Y.Map, plus the original id
    // (`ref`) so connectors copied with their shapes can be re-attached.
    nodes: nodes.map(({ id, style, ...node }) => ({ ...node, ...style, ref: id })),
  });
}

export function clipboardText(nodes: readonly StyledNode[]): string {
  return nodes
    .map((node) => node.text)
    .filter((text) => text.trim() !== "")
    .join("\n");
}

export function parseClipboard(data: string): StyledNode[] {
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return [];
  }
  if (typeof payload !== "object" || payload === null) {
    return [];
  }
  const { scribble, nodes } = payload as { scribble?: unknown; nodes?: unknown };
  if (scribble !== VERSION || !Array.isArray(nodes)) {
    return [];
  }
  return nodes.slice(0, MAX_NODES).flatMap((value, index) => {
    if (typeof value !== "object" || value === null) {
      return [];
    }
    const fields = value as Record<string, unknown>;
    const ref = fields.ref;
    const id =
      typeof ref === "string" && ref.length > 0 && ref.length <= 100 ? ref : `clip-${index}`;
    const node = parseNodeFields(id, (key) => fields[key]);
    return node ? [node] : [];
  });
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

// New ids for copies; a connector end attached to a shape copied along now
// attaches to that shape's copy, an end attached to anything else is let go
// (its coordinates already are where it was drawn).
export function assignCopyIds(
  copies: readonly Copy[],
  newId: () => string = () => crypto.randomUUID(),
): { id: string; node: NewNode }[] {
  const ids = new Map(copies.map((copy) => [copy.sourceId, newId()]));
  const remap = (binding: Binding | null | undefined) => {
    const id = binding && ids.get(binding.nodeId);
    return id && binding ? { ...binding, nodeId: id } : null;
  };
  return copies.map(({ sourceId, ...node }) => ({
    id: ids.get(sourceId) as string,
    node:
      node.type === "line"
        ? { ...node, startBinding: remap(node.startBinding), endBinding: remap(node.endBinding) }
        : // Inside a copied frame: in its copy. Otherwise the frame it was in
          // is kept (the editor checks it still holds the copy).
          { ...node, ...(node.parent && ids.has(node.parent) && { parent: ids.get(node.parent) }) },
  }));
}
