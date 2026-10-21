// A page's diagrams (sequences, mind maps, data models): the project's
// templates the «+ Вставить» palette offers as copies («Шаблоны проекта»).
// Computed on the server whenever a page document is stored, beside its
// thumbnail and block index (server/index.ts, `pages.diagrams`), listed for a
// project by `GET /projects/:pid/templates` and one node fetched when it is
// put in. No page ever opens another page's document for it.
import { PAGE_SCHEMA } from "./page-schema.ts";
import type { RawNode } from "./preview.ts";

export type TemplateKind = "sequence" | "mindmap" | "datamodel";

// A kind's default name (the node's `text` when it was put in): not a name of
// its own.
export const TEMPLATE_KIND_NAMES: Record<TemplateKind, string> = {
  sequence: "Последовательность",
  mindmap: "Карта мыслей",
  datamodel: "Модель данных",
};

// Raised when what an entry holds or how it is derived changes.
const DIAGRAMS_FORMAT = 1;
// What a stored index was computed at: a new format and every page schema
// step make the startup backfill compute it again (server/db/page-diagrams.ts).
export const PAGE_DIAGRAMS_VERSION = PAGE_SCHEMA + DIAGRAMS_FORMAT;

// Diagrams indexed per page (the first ones in z-order), and the biggest node
// (as JSON) kept to be copied: bigger ones are not offered.
export const MAX_PAGE_DIAGRAMS = 50;
export const MAX_TEMPLATE_BYTES = 256 * 1024;

export interface PageDiagram {
  id: string;
  kind: TemplateKind;
  // Its own name, else its frame's (what a sheet is about), else its map's
  // centre, else the kind's.
  name: string;
  // Participants / a map's nodes (the centre too) / tables.
  count: number;
  // The sheet (top-level frame) holding it; null: the page.
  frame: string | null;
}

export interface StoredPageDiagram extends PageDiagram {
  // The node's fields as stored.
  node: RawNode;
}

// What `pages.diagrams` holds.
export interface StoredPageDiagrams {
  version: number;
  diagrams: StoredPageDiagram[];
}

// One template of a project, as `GET /projects/:pid/templates` lists it.
export interface ProjectTemplate extends PageDiagram {
  page: string;
  pageName: string;
}

const KINDS = new Set<string>(Object.keys(TEMPLATE_KIND_NAMES));
const str = (value: unknown) => (typeof value === "string" ? value : "");
const firstLine = (text: string) => text.trim().split("\n")[0]?.trim() ?? "";
const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

// A mind map's nodes, the centre included (a cycle-safe walk, deep trees cut).
function mindCount(root: unknown): number {
  let count = 0;
  const stack: [unknown, number][] = [[root, 0]];
  const seen = new Set<unknown>();
  while (stack.length > 0) {
    const [node, depth] = stack.pop() as [unknown, number];
    if (typeof node !== "object" || node === null || seen.has(node) || depth > 64) continue;
    seen.add(node);
    count++;
    for (const child of list(record(node).children)) stack.push([child, depth + 1]);
  }
  return count;
}

function countOf(node: RawNode, kind: TemplateKind): number {
  if (kind === "sequence") return list(record(node.sequence).participants).length;
  if (kind === "datamodel") return list(record(node.er).tables).length;
  return mindCount(record(node.mindmap).root);
}

// The page's diagrams in z-order with their names, counts, sheets and nodes
// (those within MAX_TEMPLATE_BYTES); at most MAX_PAGE_DIAGRAMS. Pure and
// loosely typed: it reads stored nodes as they are.
export function pageDiagrams(nodes: readonly RawNode[]): StoredPageDiagram[] {
  const byId = new Map<string, RawNode>();
  for (const node of nodes) if (!byId.has(str(node.id))) byId.set(str(node.id), node);
  // Its holding frames, innermost first (a cycle or a missing parent ends it).
  const framesOf = (node: RawNode): RawNode[] => {
    const frames: RawNode[] = [];
    const seen = new Set<string>();
    for (let at = byId.get(str(node.parent)); at && !seen.has(str(at.id)); ) {
      seen.add(str(at.id));
      if (at.type === "frame") frames.push(at);
      at = byId.get(str(at.parent));
    }
    return frames;
  };
  const diagrams: StoredPageDiagram[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    const id = str(node.id);
    const kind = str(node.type);
    if (!id || seen.has(id) || !KINDS.has(kind)) continue;
    seen.add(id);
    const type = kind as TemplateKind;
    if (new TextEncoder().encode(JSON.stringify(node)).length > MAX_TEMPLATE_BYTES) continue;
    const frames = framesOf(node);
    const sheet = frames.at(-1);
    const own = firstLine(str(node.text));
    const centre = type === "mindmap" ? firstLine(str(record(record(node.mindmap).root).text)) : "";
    const name =
      (own && own !== TEMPLATE_KIND_NAMES[type] ? own : "") ||
      firstLine(str(frames[0]?.text)) ||
      (centre && centre !== "Тема" ? centre : "") ||
      TEMPLATE_KIND_NAMES[type];
    diagrams.push({
      id,
      kind: type,
      name: name.slice(0, 120),
      count: countOf(node, type),
      frame: sheet ? firstLine(str(sheet.text)) || "Фрейм" : null,
      node,
    });
    if (diagrams.length >= MAX_PAGE_DIAGRAMS) break;
  }
  return diagrams;
}

// The index as stored, at the current version.
export function storedPageDiagrams(nodes: readonly RawNode[]): StoredPageDiagrams {
  return { version: PAGE_DIAGRAMS_VERSION, diagrams: pageDiagrams(nodes) };
}

// What a list shows of a diagram (its node left out).
export function templateSummary({ node: _node, ...summary }: StoredPageDiagram): PageDiagram {
  return summary;
}
