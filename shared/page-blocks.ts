// A page's referable blocks (the index participants on other pages link
// through, stage 12 B): computed on the server whenever a page document is
// stored, beside its thumbnail (server/index.ts, `pages.blocks`), and listed
// for a project by `GET /projects/:pid/blocks`. No page ever opens another
// page's document for it, and nothing derived is written from a render path.
import { PAGE_SCHEMA } from "./page-schema.ts";
import type { RawNode } from "./preview.ts";

// Raised when what an entry holds or how it is derived changes.
const BLOCKS_FORMAT = 1;
// What a stored index was computed at: a new format and every page schema
// step (pages are read converted) make the startup backfill compute it again
// (server/db/page-blocks.ts).
export const PAGE_BLOCKS_VERSION = PAGE_SCHEMA + BLOCKS_FORMAT;

// Blocks indexed per page: the first ones in z-order beyond this are left out.
export const MAX_PAGE_BLOCKS = 500;

export interface PageBlock {
  id: string;
  // The first line of its words ("" when it has none: the client names it by
  // its form).
  name: string;
  // Its library form: "rect", "ellipse", "triangle" or a library shape's
  // kind ("database", "queue"…); the client maps it to the form's name and
  // a participant's kind (sequence.ts `participantKindOfShape`).
  form: string;
  // Its icons (asset ids of the project's library), when it has any.
  icons?: string[];
  // The name of the sheet (top-level frame) holding it; null: the page.
  frame: string | null;
}

// What `pages.blocks` holds.
export interface StoredPageBlocks {
  version: number;
  blocks: PageBlock[];
}

const BLOCK_TYPES = new Set(["rect", "ellipse", "triangle", "shape"]);

const str = (value: unknown) => (typeof value === "string" ? value : "");
const firstLine = (text: string) => text.trim().split("\n")[0]?.trim() ?? "";

// What a block shows: a reference «как ссылка» to another block of the page
// shows that block's words, form and icons (as src/canvas/refs.ts
// `resolveRefs`: not a missing block, itself or another reference).
function shown(node: RawNode, byId: ReadonlyMap<string, RawNode>): RawNode {
  const target = typeof node.ref === "string" ? byId.get(node.ref) : undefined;
  if (!target || target === node || !BLOCK_TYPES.has(str(target.type)) || target.ref) return node;
  return target;
}

// The page's blocks (rects, ellipses, triangles and library shapes) in
// z-order, each with its name, form, icons and sheet; at most
// MAX_PAGE_BLOCKS. Pure and loosely typed: it reads stored nodes as they are.
export function pageBlocks(nodes: readonly RawNode[]): PageBlock[] {
  // The first node of an id wins (a merged page may hold one twice).
  const byId = new Map<string, RawNode>();
  for (const node of nodes) if (!byId.has(str(node.id))) byId.set(str(node.id), node);
  // The sheet of a node: the outermost frame among its holders (a cycle or
  // a missing parent ends the walk).
  const sheetOf = (node: RawNode): string | null => {
    let sheet: RawNode | null = null;
    const seen = new Set<string>();
    for (let at = byId.get(str(node.parent)); at && !seen.has(str(at.id)); ) {
      seen.add(str(at.id));
      if (at.type === "frame") sheet = at;
      at = byId.get(str(at.parent));
    }
    return sheet ? firstLine(str(sheet.text)) || "Фрейм" : null;
  };
  const blocks: PageBlock[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    const id = str(node.id);
    if (!id || seen.has(id) || !BLOCK_TYPES.has(str(node.type))) continue;
    seen.add(id);
    const look = shown(node, byId);
    const form = look.type === "shape" ? str(look.kind) || "rect" : str(look.type);
    const icons = Array.isArray(look.icons)
      ? look.icons.filter((icon): icon is string => typeof icon === "string").slice(0, 12)
      : [];
    blocks.push({
      id,
      name: firstLine(str(look.text)).slice(0, 200),
      form,
      ...(icons.length > 0 && { icons }),
      frame: sheetOf(node),
    });
    if (blocks.length >= MAX_PAGE_BLOCKS) break;
  }
  return blocks;
}

// The index as stored, at the current version.
export function storedPageBlocks(nodes: readonly RawNode[]): StoredPageBlocks {
  return { version: PAGE_BLOCKS_VERSION, blocks: pageBlocks(nodes) };
}

// One page of a project's index, as `GET /projects/:pid/blocks` lists it (in
// the pages' order; a page never stored, or not indexed yet, has none).
export interface ProjectPageBlocks {
  id: string;
  name: string;
  blocks: PageBlock[];
}
