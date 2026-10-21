// A data model's tables (pure, the design's sheet 12 and the spec's 2.9):
// a table has a name, a schema and typed columns, some of them primary (PK)
// or foreign keys (FK) pointing at another table's column. The tables live
// in one data-model object (er-diagram.ts), which lays them out and draws
// the relations from the foreign keys.
import dagre from "@dagrejs/dagre";
import type { TableSettings } from "@shared/er-model";
import type { Point } from "./geometry";

// A table as stored and how it is read (shared with the server, which
// writes models as SQL for the agent: shared/er-model.ts).
export { MAX_COLUMNS, parseTable, type TableColumn, type TableSettings } from "@shared/er-model";

export const TABLE_HEADER = 34;
export const TABLE_ROW = 24;
// A new table's width; tables widen to their words up to the widest.
export const TABLE_WIDTH = 240;
export const TABLE_MIN_WIDTH = 128;
export const TABLE_MAX_WIDTH = 480;
export const TABLE_RADIUS = 6;
export const DEFAULT_SHOWN = 6;

// The words' sizes (px at scale 1), in IBM Plex Mono but «+ ещё N колонок».
export const TABLE_FONT = {
  name: 12.5,
  schema: 10.5,
  column: 11.5,
  type: 11.5,
  badge: 9.5,
  more: 11,
  relation: 10,
};

export const TABLE_TONES = {
  // Facts (tables with foreign keys) and dimensions.
  fact: { border: "#d2ae3c", header: "#fcf3d2" },
  dim: { border: "#7fa0da", header: "#e6eefb" },
};

export const TABLE_COLORS = {
  text: "#28211d",
  muted: "#706762",
  rule: "#f0ece9",
  highlight: "#f3eefc",
  pick: "#6d28d9",
  pk: { fill: "#fcf3d2", text: "#7a5a00" },
  fk: { fill: "#e6eefb", text: "#1e3a6e" },
  relation: "#57504b",
};

export function tableTone(table: TableSettings) {
  return table.columns.some((column) => column.fk) ? TABLE_TONES.fact : TABLE_TONES.dim;
}

// How wide words are in IBM Plex Mono (every glyph 0.6 em; wide ones — CJK,
// emoji — two cells): the same on every client, fonts loaded or not, so a
// table's width (and with it the object's box, which is stored) never
// depends on who measured it.
export function monoWidth(words: string, size: number): number {
  let cells = 0;
  for (const char of words) {
    const code = char.codePointAt(0) ?? 0;
    cells += code >= 0x1100 && (code <= 0x115f || (code >= 0x2e80 && code <= 0xffdc)) ? 2 : 1;
    if (code >= 0x1f000) cells += 1;
  }
  return cells * 0.6 * size;
}

// «+ ещё N колонок» and «N колонок · развернуть» are in the UI's sans font:
// a generous estimate (they are short).
export const sansWidth = (words: string, size: number): number => [...words].length * 0.58 * size;

// A new column's name: «column_3».
export function newColumnName(table: TableSettings): string {
  const names = new Set(table.columns.map((column) => column.name));
  let n = table.columns.length + 1;
  while (names.has(`column_${n}`)) n++;
  return `column_${n}`;
}

// Places the tables by their relations: facts on the left, the tables they
// refer to on their right, in layers (dagre); top-left corners from (0, 0).
export function layoutTables(
  tables: readonly { id: string; width: number; height: number; refs: readonly string[] }[],
): Map<string, Point> {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: "LR", nodesep: 48, ranksep: 120, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));
  const ids = new Set(tables.map((table) => table.id));
  for (const table of tables) g.setNode(table.id, { width: table.width, height: table.height });
  for (const table of tables) {
    table.refs.forEach((ref, i) => {
      if (ids.has(ref) && ref !== table.id) g.setEdge(table.id, ref, {}, `${table.id}:${i}`);
    });
  }
  dagre.layout(g);
  const placed = new Map<string, Point>();
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  for (const table of tables) {
    const node = g.node(table.id) as { x: number; y: number };
    const at = { x: node.x - table.width / 2, y: node.y - table.height / 2 };
    placed.set(table.id, at);
    left = Math.min(left, at.x);
    top = Math.min(top, at.y);
  }
  for (const [id, at] of placed) placed.set(id, { x: at.x - left, y: at.y - top });
  return placed;
}
