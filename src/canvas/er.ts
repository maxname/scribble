// Data models (pure, the design's sheet 12 and the «Модель данных» frame):
// a table is a block with a name, a schema and typed columns, some of them
// primary (PK) or foreign keys (FK) pointing at another table's column. The
// relations are drawn from the foreign keys themselves — from the column's
// row to the referenced column's, with a crow's foot on the «many» side and
// a double bar on the «one» side — so there is nothing to keep in sync.
import dagre from "@dagrejs/dagre";
import type { Box, Point } from "./geometry";

export interface TableColumn {
  id: string;
  name: string;
  type: string;
  pk?: true;
  // The referenced column: a table node and its column.
  fk?: { table: string; column: string };
}

export interface TableSettings {
  name: string;
  schema?: string;
  columns: TableColumn[];
  // Only the header and a «N колонок · развернуть» row.
  collapsed?: true;
  // How many columns are shown; the rest are «+ ещё N колонок».
  shown?: number;
}

export const TABLE_HEADER = 34;
export const TABLE_ROW = 24;
export const TABLE_WIDTH = 240;
export const MAX_COLUMNS = 200;
export const DEFAULT_SHOWN = 6;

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
  pk: { fill: "#fcf3d2", text: "#7a5a00" },
  fk: { fill: "#e6eefb", text: "#1e3a6e" },
  relation: "#57504b",
};

const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

export function parseTable(value: unknown): TableSettings {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const columns: TableColumn[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw.columns) ? raw.columns.slice(0, MAX_COLUMNS) : []) {
    if (typeof item !== "object" || item === null) continue;
    const column = item as Record<string, unknown>;
    const id = text(column.id, 100);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const fk = column.fk as { table?: unknown; column?: unknown } | undefined;
    columns.push({
      id,
      name: text(column.name, 80),
      type: text(column.type, 40),
      ...(column.pk === true && { pk: true as const }),
      ...(fk &&
        typeof fk.table === "string" &&
        typeof fk.column === "string" &&
        fk.table.length <= 100 &&
        fk.column.length <= 100 && { fk: { table: fk.table, column: fk.column } }),
    });
  }
  const schema = text(raw.schema, 40);
  const shown =
    typeof raw.shown === "number" && Number.isInteger(raw.shown) && raw.shown >= 1
      ? Math.min(raw.shown, MAX_COLUMNS)
      : undefined;
  return {
    name: text(raw.name, 80) || "table",
    ...(schema && { schema }),
    columns,
    ...(raw.collapsed === true && { collapsed: true as const }),
    ...(shown && { shown }),
  };
}

export function tableTone(table: TableSettings) {
  return table.columns.some((column) => column.fk) ? TABLE_TONES.fact : TABLE_TONES.dim;
}

// The columns drawn, and how many are left out.
export function visibleColumns(table: TableSettings): { columns: TableColumn[]; more: number } {
  if (table.collapsed) return { columns: [], more: table.columns.length };
  const shown = table.shown ?? DEFAULT_SHOWN;
  // «+ ещё 1 колонка» takes as much room as the column itself: show it.
  const count = table.columns.length <= shown + 1 ? table.columns.length : shown;
  return { columns: table.columns.slice(0, count), more: table.columns.length - count };
}

// The height a table needs: the header, its rows and the «ещё» row.
export function tableHeight(table: TableSettings): number {
  const { columns, more } = visibleColumns(table);
  const rows = columns.length + (more > 0 || table.collapsed ? 1 : 0);
  return TABLE_HEADER + Math.max(1, rows) * TABLE_ROW;
}

// Where a column's row is (its middle); a hidden column: the header's.
export function columnY(box: Box, table: TableSettings, columnId: string): number {
  const index = visibleColumns(table).columns.findIndex((column) => column.id === columnId);
  return index === -1
    ? box.y + TABLE_HEADER / 2
    : box.y + TABLE_HEADER + index * TABLE_ROW + TABLE_ROW / 2;
}

export interface Relation {
  // The table and column holding the foreign key («many»).
  from: { table: string; column: string };
  // The referenced table and column («one»).
  to: { table: string; column: string };
  // From the «many» end to the «one» end; the first and the last segments
  // are horizontal.
  path: Point[];
  // Which way each end leaves its table: 1 to the right, -1 to the left.
  fromDir: 1 | -1;
  toDir: 1 | -1;
}

const STUB = 24;
// Between parallel vertical runs of relations.
const TRACK = 8;

// Every relation between `tables`, from their foreign keys (keys to missing
// tables or columns are left out).
export function tableRelations(
  tables: readonly { id: string; box: Box; table: TableSettings }[],
): Relation[] {
  const byId = new Map(tables.map((table) => [table.id, table]));
  const relations: Relation[] = [];
  for (const source of tables) {
    for (const column of source.table.columns) {
      if (!column.fk) continue;
      const target = byId.get(column.fk.table);
      if (!target?.table.columns.some((other) => other.id === column.fk?.column)) {
        continue;
      }
      const a = source.box;
      const b = target.box;
      const ay = columnY(a, source.table, column.id);
      const by = columnY(b, target.table, column.fk.column);
      let path: Point[];
      let fromDir: 1 | -1;
      let toDir: 1 | -1;
      if (target.id === source.id) {
        // A table referring to itself: out of its right side and back.
        const x = a.x + a.width + STUB;
        path = [
          { x: a.x + a.width, y: ay },
          { x, y: ay },
          { x, y: by },
          { x: a.x + a.width, y: by },
        ];
        fromDir = 1;
        toDir = 1;
      } else if (b.x >= a.x + a.width + STUB) {
        const mid = (a.x + a.width + b.x) / 2;
        path = [
          { x: a.x + a.width, y: ay },
          { x: mid, y: ay },
          { x: mid, y: by },
          { x: b.x, y: by },
        ];
        fromDir = 1;
        toDir = -1;
      } else if (a.x >= b.x + b.width + STUB) {
        const mid = (b.x + b.width + a.x) / 2;
        path = [
          { x: a.x, y: ay },
          { x: mid, y: ay },
          { x: mid, y: by },
          { x: b.x + b.width, y: by },
        ];
        fromDir = -1;
        toDir = 1;
      } else {
        // One above the other: round the right sides.
        const x = Math.max(a.x + a.width, b.x + b.width) + STUB;
        path = [
          { x: a.x + a.width, y: ay },
          { x, y: ay },
          { x, y: by },
          { x: b.x + b.width, y: by },
        ];
        fromDir = 1;
        toDir = 1;
      }
      relations.push({
        from: { table: source.id, column: column.id },
        to: { table: target.id, column: column.fk.column },
        path,
        fromDir,
        toDir,
      });
    }
  }
  // Relations leaving a table on the same side run on their own vertical
  // tracks, a few pixels apart, so they do not merge into one.
  const groups = new Map<string, Relation[]>();
  for (const relation of relations) {
    const key = `${relation.from.table}|${relation.fromDir}`;
    groups.set(key, [...(groups.get(key) ?? []), relation]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    // The topmost target gets the outermost track on the way up, and so on.
    group.sort((a, b) => (a.path[2] as Point).y - (b.path[2] as Point).y);
    group.forEach((relation, i) => {
      const shift = (i - (group.length - 1) / 2) * TRACK * relation.fromDir;
      for (const k of [1, 2]) {
        const point = relation.path[k] as Point;
        relation.path[k] = { x: point.x + shift, y: point.y };
      }
    });
  }
  return relations;
}

// The ends' marks: a crow's foot (three prongs and a bar) at the «many» end,
// a double bar at the «one» end. Segments in world coordinates.
export function relationMarks(relation: Relation): [Point, Point][] {
  const start = relation.path[0] as Point;
  const end = relation.path.at(-1) as Point;
  const f = relation.fromDir;
  const t = relation.toDir;
  return [
    [
      { x: start.x, y: start.y - 7 },
      { x: start.x + 12 * f, y: start.y },
    ],
    [
      { x: start.x, y: start.y + 7 },
      { x: start.x + 12 * f, y: start.y },
    ],
    [
      { x: start.x + 16 * f, y: start.y - 7 },
      { x: start.x + 16 * f, y: start.y + 7 },
    ],
    [
      { x: end.x + 6 * t, y: end.y - 7 },
      { x: end.x + 6 * t, y: end.y + 7 },
    ],
    [
      { x: end.x + 11 * t, y: end.y - 7 },
      { x: end.x + 11 * t, y: end.y + 7 },
    ],
  ];
}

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
