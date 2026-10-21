// A data model is one canvas object (pure, the spec's 2.9, decision R2): a
// `datamodel` node whose `er` holds its tables and the relations between
// them. A table's position is from the object's top-left corner past its
// padding (ER_PAD), in the object's own units (diagram.ts scales them);
// foreign keys and relations name tables and columns of the same model.
// The object's box follows its tables: they never lie above or left of its
// corner (`normalizeEr` moves the corner instead), its size is the layout's.
// Every edit here returns a new model (settings are never changed in place:
// layouts are cached by the settings object).
import { DATAMODEL_PAD } from "@shared/datamodel";
import {
  type Cardinality,
  type DataModelSource,
  findTable,
  type RelationEnd,
} from "../diagram/data-model";
import {
  DEFAULT_SHOWN,
  layoutTables,
  MAX_COLUMNS,
  monoWidth,
  newColumnName,
  parseTable,
  sansWidth,
  TABLE_FONT,
  TABLE_HEADER,
  TABLE_MAX_WIDTH,
  TABLE_MIN_WIDTH,
  TABLE_ROW,
  TABLE_WIDTH,
  type TableColumn,
  type TableSettings,
} from "./er";
import { type Box, GRID, type Point, snap } from "./geometry";

export interface ErTable {
  id: string;
  x: number;
  y: number;
  // At least this wide (a new table's width, or an old table's own); wider
  // when its words need it (`erTableWidth`).
  width: number;
  table: TableSettings;
}
export interface ErEnd {
  table: string;
  column?: string;
}
export interface ErRelation {
  id: string;
  from: ErEnd;
  to: ErEnd;
  cardinality: Cardinality;
  label?: string;
}
export interface ErSettings {
  tables: ErTable[];
  relations: ErRelation[];
  notation: "crow" | "uml";
  showTypes: boolean;
  keysOnly: boolean;
}
// What is picked in a model being edited: a table, a column of it, or a
// relation (`relation`; then `table` and `column` are its «from» end).
export interface ErPick {
  table: string;
  column: string | null;
  relation?: string;
}
export type ErColumnPatch = {
  name?: string;
  type?: string;
  pk?: boolean;
  fk?: { table: string; column: string } | null;
};
export type ErTablePatch = {
  name?: string;
  schema?: string;
  collapsed?: boolean;
  shown?: number;
};

export const MAX_ER_TABLES = 100;
export const MAX_ER_RELATIONS = 1000;
export const ER_PAD = DATAMODEL_PAD;
// The smallest object (an empty model).
const MIN_SIZE = { width: 160, height: 96 };

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
const idOf = (v: unknown) => (typeof v === "string" ? v.slice(0, 100) : "");
const position = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100000, v)) : 0;
const columnKey = (table: string, column: string) => `${table}\u0000${column}`;

// The model as stored (anything else read as an empty model): tables with
// unique ids (at most MAX_ER_TABLES), foreign keys only to columns of the
// model, relations only between its tables and columns; a foreign key no
// relation starts from gets one (`fk:<table>:<column>`, many-to-one: how
// tables made before relations were kept carry theirs).
export function parseEr(value: unknown): ErSettings {
  const raw = record(value);
  const seen = new Set<string>();
  const tables: ErTable[] = [];
  for (const item of Array.isArray(raw.tables) ? raw.tables.slice(0, MAX_ER_TABLES) : []) {
    const row = record(item);
    const id = idOf(row.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    tables.push({
      id,
      x: position(row.x),
      y: position(row.y),
      width: Math.max(TABLE_MIN_WIDTH, Math.min(1000, position(row.width) || TABLE_WIDTH)),
      table: parseTable(row.table),
    });
  }
  const columns = new Set<string>();
  for (const table of tables) {
    for (const column of table.table.columns) columns.add(columnKey(table.id, column.id));
  }
  for (const table of tables) {
    if (!table.table.columns.some((column) => column.fk)) continue;
    table.table = {
      ...table.table,
      columns: table.table.columns.map((column) => {
        if (!column.fk || columns.has(columnKey(column.fk.table, column.fk.column))) return column;
        const { fk: _fk, ...plain } = column;
        return plain;
      }),
    };
  }
  const relations: ErRelation[] = [];
  const relationIds = new Set<string>();
  const end = (v: unknown): ErEnd | null => {
    const e = record(v);
    const table = idOf(e.table);
    const column = idOf(e.column);
    if (!seen.has(table) || (column && !columns.has(columnKey(table, column)))) return null;
    return { table, ...(column && { column }) };
  };
  for (const item of Array.isArray(raw.relations) ? raw.relations.slice(0, MAX_ER_RELATIONS) : []) {
    const row = record(item);
    const id = idOf(row.id);
    const from = end(row.from);
    const to = end(row.to);
    if (!id || relationIds.has(id) || !from || !to) continue;
    relationIds.add(id);
    relations.push({
      id,
      from,
      to,
      cardinality: row.cardinality === "1:1" || row.cardinality === "n:n" ? row.cardinality : "n:1",
      ...(typeof row.label === "string" && row.label && { label: row.label.slice(0, 200) }),
    });
  }
  // Foreign keys no relation starts from: theirs.
  const keyed = new Set(
    relations.flatMap((r) => (r.from.column ? [columnKey(r.from.table, r.from.column)] : [])),
  );
  for (const table of tables) {
    for (const column of table.table.columns) {
      if (!column.fk || keyed.has(columnKey(table.id, column.id))) continue;
      relations.push({
        id: `fk:${table.id}:${column.id}`,
        from: { table: table.id, column: column.id },
        to: column.fk,
        cardinality: "n:1",
      });
    }
  }
  return {
    tables,
    relations,
    notation: raw.notation === "uml" ? "uml" : "crow",
    showTypes: raw.showTypes !== false,
    keysOnly: raw.keysOnly === true,
  };
}

// --- rows and sizes ---

// What a table shows: its columns (keys only when the model shows only
// keys), the first `shown` of them and «+ ещё N колонок» for the rest (one
// left over is shown instead), or only «N колонок · развернуть» when folded.
// The column `picked` in it is drawn whatever hides it (after the others):
// it is being edited, here only — a table's size for the stored box never
// counts it.
export interface ErRows {
  columns: TableColumn[];
  // Columns not drawn: «+ ещё N колонок».
  more: number;
  folded: boolean;
}

export function erRows(
  settings: ErSettings,
  table: TableSettings,
  picked: string | null = null,
): ErRows {
  const all = settings.keysOnly ? table.columns.filter((c) => c.pk || c.fk) : table.columns;
  const shown = table.shown ?? DEFAULT_SHOWN;
  const drawn = table.collapsed ? [] : all.length <= shown + 1 ? all : all.slice(0, shown);
  const extra =
    picked && !drawn.some((c) => c.id === picked)
      ? table.columns.find((c) => c.id === picked)
      : undefined;
  const hidden = all.length - drawn.length;
  return {
    columns: extra ? [...drawn, extra] : drawn,
    more: table.collapsed ? 0 : hidden - (extra && all.includes(extra) ? 1 : 0),
    folded: !!table.collapsed,
  };
}

// A table's height: its header, its rows and the «ещё» / folded row (one
// row at least: «Нет колонок»).
export function erTableHeight(
  settings: ErSettings,
  table: TableSettings,
  picked: string | null = null,
): number {
  const rows = erRows(settings, table, picked);
  const count = rows.columns.length + (rows.more > 0 || rows.folded ? 1 : 0);
  return TABLE_HEADER + Math.max(1, count) * TABLE_ROW;
}

// A row's key badges: PK (with a key glyph) and FK, 4px apart.
export const BADGE = {
  pk: monoWidth("PK", TABLE_FONT.badge) + 8 + 13,
  fk: monoWidth("FK", TABLE_FONT.badge) + 8,
  gap: 4,
};
export function badgesWidth(column: TableColumn): number {
  const widths = [column.fk ? BADGE.fk : 0, column.pk ? BADGE.pk : 0].filter((w) => w > 0);
  return widths.reduce((sum, w) => sum + w, 0) + BADGE.gap * Math.max(0, widths.length - 1);
}
// The widest a table's type column gets (the rest of a long type is cut).
const TYPE_MAX = 200;

// The column of types a table's rows share (0: types hidden), as wide as its
// widest type up to TYPE_MAX.
export function erTypeWidth(settings: ErSettings, table: TableSettings): number {
  if (!settings.showTypes) return 0;
  const all = settings.keysOnly ? table.columns.filter((c) => c.pk || c.fk) : table.columns;
  return Math.min(TYPE_MAX, Math.max(0, ...all.map((c) => monoWidth(c.type, TABLE_FONT.type))));
}

// How wide a table is: as its words need — the header (glyph, name, schema),
// every row it may show (name, badges, the type column), the «ещё» row —,
// on the grid, up to TABLE_MAX_WIDTH; never narrower than its own width.
// Measured the same everywhere (`monoWidth`); what does not fit then is cut
// with an ellipsis when drawn.
export function erTableWidth(settings: ErSettings, t: ErTable): number {
  const { table } = t;
  const header =
    27 +
    monoWidth(table.name, TABLE_FONT.name) +
    (table.schema ? 16 + monoWidth(table.schema, TABLE_FONT.schema) : 0) +
    10;
  const types = erTypeWidth(settings, table);
  const all = settings.keysOnly ? table.columns.filter((c) => c.pk || c.fk) : table.columns;
  const rows = all.map((column) => {
    const badges = badgesWidth(column);
    return 20 + monoWidth(column.name, TABLE_FONT.column) + 8 + badges + (badges ? 8 : 0) + types;
  });
  const more = 20 + sansWidth(`${table.columns.length} колонок · развернуть`, TABLE_FONT.more);
  const need = Math.ceil(Math.max(header, more, ...rows) / GRID) * GRID;
  return Math.max(t.width, Math.min(TABLE_MAX_WIDTH, need));
}

// --- layout ---

export interface ErLaidTable extends ErTable {
  // Its box, from the object's corner (its own units).
  box: Box;
  rows: ErRows;
  // The width of its type column (0: types hidden).
  types: number;
}

// A relation's route between its tables, from its «from» end: out of a
// side, across, into the other table's side; the first and the last
// segments are horizontal. A column's end is at its row (a hidden column's
// and a table's at the header).
export interface ErRoute {
  relation: ErRelation;
  path: Point[];
  // Which way each end leaves its table: 1 to the right, -1 to the left.
  fromDir: 1 | -1;
  toDir: 1 | -1;
}

export interface ErLayout {
  tables: ErLaidTable[];
  routes: ErRoute[];
  // The object's own size (its padding included).
  width: number;
  height: number;
}

const STUB = 24;
// Between parallel vertical runs of relations leaving one side of a table.
export const ER_TRACK = 8;

function rowY(table: ErLaidTable, column?: string): number {
  const index = column ? table.rows.columns.findIndex((c) => c.id === column) : -1;
  return index === -1
    ? table.box.y + TABLE_HEADER / 2
    : table.box.y + TABLE_HEADER + index * TABLE_ROW + TABLE_ROW / 2;
}

function route(relation: ErRelation, a: ErLaidTable, b: ErLaidTable): ErRoute {
  const A = a.box;
  const B = b.box;
  let ay = rowY(a, relation.from.column);
  let by = rowY(b, relation.to.column);
  if (a.id === b.id) {
    // A table referring to itself: out of its right side and back.
    if (ay === by) {
      ay -= 6;
      by += 6;
    }
    const x = A.x + A.width + STUB;
    return {
      relation,
      path: [
        { x: A.x + A.width, y: ay },
        { x, y: ay },
        { x, y: by },
        { x: A.x + A.width, y: by },
      ],
      fromDir: 1,
      toDir: 1,
    };
  }
  if (B.x >= A.x + A.width + STUB) {
    const mid = (A.x + A.width + B.x) / 2;
    return {
      relation,
      path: [
        { x: A.x + A.width, y: ay },
        { x: mid, y: ay },
        { x: mid, y: by },
        { x: B.x, y: by },
      ],
      fromDir: 1,
      toDir: -1,
    };
  }
  if (A.x >= B.x + B.width + STUB) {
    const mid = (B.x + B.width + A.x) / 2;
    return {
      relation,
      path: [
        { x: A.x, y: ay },
        { x: mid, y: ay },
        { x: mid, y: by },
        { x: B.x + B.width, y: by },
      ],
      fromDir: -1,
      toDir: 1,
    };
  }
  // One above the other: round the right sides.
  const x = Math.max(A.x + A.width, B.x + B.width) + STUB;
  return {
    relation,
    path: [
      { x: A.x + A.width, y: ay },
      { x, y: ay },
      { x, y: by },
      { x: B.x + B.width, y: by },
    ],
    fromDir: 1,
    toDir: 1,
  };
}

const ORIGIN: Point = { x: 0, y: 0 };
const layouts = new WeakMap<ErSettings, Map<string, ErLayout>>();

function layoutLocal(settings: ErSettings, picked: string | null): ErLayout {
  const tables: ErLaidTable[] = settings.tables.map((t) => ({
    ...t,
    box: {
      x: ER_PAD + t.x,
      y: ER_PAD + t.y,
      width: erTableWidth(settings, t),
      height: erTableHeight(settings, t.table, picked),
    },
    rows: erRows(settings, t.table, picked),
    types: erTypeWidth(settings, t.table),
  }));
  const byId = new Map(tables.map((t) => [t.id, t]));
  const routes: ErRoute[] = [];
  for (const relation of settings.relations) {
    const a = byId.get(relation.from.table);
    const b = byId.get(relation.to.table);
    if (a && b) routes.push(route(relation, a, b));
  }
  // Relations leaving a table on the same side run on their own vertical
  // tracks, ER_TRACK apart, so they do not merge into one: the topmost
  // target gets the outermost track on the way up, and so on.
  const sides = new Map<string, ErRoute[]>();
  for (const r of routes) {
    const key = `${r.relation.from.table}|${r.fromDir}`;
    sides.set(key, [...(sides.get(key) ?? []), r]);
  }
  for (const group of sides.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => (a.path[2] as Point).y - (b.path[2] as Point).y);
    group.forEach((r, i) => {
      const shift = (i - (group.length - 1) / 2) * ER_TRACK * r.fromDir;
      for (const k of [1, 2]) {
        const point = r.path[k] as Point;
        r.path[k] = { x: point.x + shift, y: point.y };
      }
    });
  }
  const right = Math.max(
    0,
    ...tables.map((t) => t.box.x + t.box.width),
    ...routes.flatMap((r) => r.path.map((p) => p.x)),
  );
  const bottom = Math.max(
    0,
    ...tables.map((t) => t.box.y + t.box.height),
    ...routes.flatMap((r) => r.path.map((p) => p.y)),
  );
  return {
    tables,
    routes,
    width: Math.max(MIN_SIZE.width, Math.ceil(right + ER_PAD)),
    height: Math.max(MIN_SIZE.height, Math.ceil(bottom + ER_PAD)),
  };
}

// The model laid out: its tables' boxes and rows, the relations' routes and
// the object's size, from `origin` (the object's corner; boxes and routes
// in the object's own units from there). `picked`: the column drawn whatever
// hides it (see `erRows`); the object's stored size is the layout without.
// Cached per settings object.
export function layoutEr(
  settings: ErSettings,
  origin: Point = ORIGIN,
  picked: string | null = null,
): ErLayout {
  let cached = layouts.get(settings);
  if (!cached) {
    cached = new Map();
    layouts.set(settings, cached);
  }
  let laid = cached.get(picked ?? "");
  if (!laid) {
    laid = layoutLocal(settings, picked);
    cached.set(picked ?? "", laid);
  }
  if (origin.x === 0 && origin.y === 0) return laid;
  const at = (p: Point) => ({ x: p.x + origin.x, y: p.y + origin.y });
  return {
    ...laid,
    tables: laid.tables.map((t) => ({ ...t, box: { ...t.box, ...at(t.box) } })),
    routes: laid.routes.map((r) => ({ ...r, path: r.path.map(at) })),
  };
}

// What is under `point` (from the object's corner `origin`, the object's own
// units): a table, and the column of its row (null: its header or the «ещё»
// row). The topmost table wins.
export function erHit(
  settings: ErSettings,
  origin: Point,
  point: Point,
  picked: string | null = null,
): ErPick | null {
  const p = { x: point.x - origin.x, y: point.y - origin.y };
  for (const table of layoutEr(settings, ORIGIN, picked).tables.toReversed()) {
    const b = table.box;
    if (p.x < b.x || p.x > b.x + b.width || p.y < b.y || p.y > b.y + b.height) continue;
    const index = Math.floor((p.y - b.y - TABLE_HEADER) / TABLE_ROW);
    return { table: table.id, column: index < 0 ? null : (table.rows.columns[index]?.id ?? null) };
  }
  return null;
}

// The column drawn whatever hides it (`erRows`): the picked one (not a
// relation's end).
export function erDrawnColumn(pick: ErPick | null): string | null {
  return pick && !pick.relation ? pick.column : null;
}

// What stays picked after the model changed (someone else, the agent): the
// relation, else the table and its column, while they are there.
export function erKeepPick(settings: ErSettings, pick: ErPick | null): ErPick | null {
  if (!pick) return null;
  const relation = pick.relation && settings.relations.find((r) => r.id === pick.relation);
  if (relation) {
    return {
      table: relation.from.table,
      column: relation.from.column ?? null,
      relation: relation.id,
    };
  }
  const table = settings.tables.find((t) => t.id === pick.table);
  if (!table) return null;
  const column = table.table.columns.some((c) => c.id === pick.column) ? pick.column : null;
  return pick.relation === undefined && column === pick.column ? pick : { table: table.id, column };
}

// The columns lit while a relation is picked: its ends' (table → columns).
export function erHighlights(
  settings: ErSettings,
  pick: ErPick | null,
): ReadonlyMap<string, ReadonlySet<string>> {
  const lit = new Map<string, Set<string>>();
  const relation = pick?.relation && settings.relations.find((r) => r.id === pick.relation);
  if (!relation) return lit;
  for (const end of [relation.from, relation.to]) {
    if (!end.column) continue;
    const columns = lit.get(end.table) ?? new Set<string>();
    columns.add(end.column);
    lit.set(end.table, columns);
  }
  return lit;
}

// --- the object's box ---

// The tables moved so none lies above or left of the object's corner and
// the first ones touch its padding: by how much (`dx`, `dy`, the object's
// units) — the object's corner moves by as much, so the tables keep their
// places in the world.
export function normalizeEr(settings: ErSettings): {
  settings: ErSettings;
  dx: number;
  dy: number;
} {
  if (settings.tables.length === 0) return { settings, dx: 0, dy: 0 };
  const dx = Math.min(...settings.tables.map((t) => t.x));
  const dy = Math.min(...settings.tables.map((t) => t.y));
  if (dx === 0 && dy === 0) return { settings, dx, dy };
  return {
    settings: {
      ...settings,
      tables: settings.tables.map((t) => ({ ...t, x: t.x - dx, y: t.y - dy })),
    },
    dx,
    dy,
  };
}

// The model as it is written with its object: normalized (`normalizeEr`),
// read back as stored; its box at `node`'s corner moved by as much, its size
// the layout's at `scale`.
export function erWrite(
  settings: ErSettings,
  node: Point,
  scale: number,
): { er: ErSettings; x: number; y: number; width: number; height: number } {
  const { settings: placed, dx, dy } = normalizeEr(settings);
  const er = parseEr(placed);
  const laid = layoutEr(er);
  return {
    er,
    x: node.x + dx * scale,
    y: node.y + dy * scale,
    width: laid.width * scale,
    height: laid.height * scale,
  };
}

// A table dragged so its top-left corner is at `world` (snapped to `grid`):
// the model with it there and the object's corner moved to keep the tables
// inside it (`normalizeEr`). For the drag's preview and its one write.
export function placeErTable(
  settings: ErSettings,
  node: Point,
  scale: number,
  table: string,
  world: Point,
  grid = GRID,
): { er: ErSettings; x: number; y: number; width: number; height: number } {
  const local = {
    x: (snap(world.x, grid) - node.x) / scale - ER_PAD,
    y: (snap(world.y, grid) - node.y) / scale - ER_PAD,
  };
  return erWrite(
    { ...settings, tables: settings.tables.map((t) => (t.id === table ? { ...t, ...local } : t)) },
    node,
    scale,
  );
}

// --- edits ---

// A table's name, schema, folding or how many of its columns show.
export function setErTable(settings: ErSettings, table: string, patch: ErTablePatch): ErSettings {
  return {
    ...settings,
    tables: settings.tables.map((t) => {
      if (t.id !== table) return t;
      const { collapsed: _collapsed, ...open } = t.table;
      return {
        ...t,
        table: parseTable({
          ...(patch.collapsed === false ? open : t.table),
          ...(patch.name !== undefined && { name: patch.name }),
          ...(patch.schema !== undefined && { schema: patch.schema }),
          ...(patch.collapsed === true && { collapsed: true }),
          ...(patch.shown !== undefined && { shown: patch.shown }),
        }),
      };
    }),
  };
}

// A column's name, type, primary key or foreign key. A new (or no) foreign
// key replaces the relations from the column (the key's own comes back with
// `parseEr`).
export function setErColumn(
  settings: ErSettings,
  table: string,
  column: string,
  patch: ErColumnPatch,
): ErSettings {
  return parseEr({
    ...settings,
    relations:
      patch.fk !== undefined
        ? settings.relations.filter((r) => !(r.from.table === table && r.from.column === column))
        : settings.relations,
    tables: settings.tables.map((t) => {
      if (t.id !== table) return t;
      const columns = t.table.columns.map((c) => {
        if (c.id !== column) return c;
        const next: TableColumn = { ...c };
        if (patch.name !== undefined) next.name = patch.name;
        if (patch.type !== undefined) next.type = patch.type;
        if (patch.pk === true) next.pk = true;
        if (patch.pk === false) delete next.pk;
        if (patch.fk) next.fk = patch.fk;
        if (patch.fk === null) delete next.fk;
        return next;
      });
      return { ...t, table: parseTable({ ...t.table, columns }) };
    }),
  });
}

// «+ Колонка»: a text column at the end of a table, named «column_N». The
// table unfolds and shows as many columns as it takes for the new one to be
// drawn (but «Только ключи» stays: there it is drawn while picked only).
// Null when the table is gone or full.
export function addErColumn(
  settings: ErSettings,
  table: string,
  newId: () => string = () => crypto.randomUUID(),
): { settings: ErSettings; column: string } | null {
  const found = settings.tables.find((t) => t.id === table);
  if (!found || found.table.columns.length >= MAX_COLUMNS) return null;
  const column: TableColumn = { id: newId(), name: newColumnName(found.table), type: "text" };
  const { collapsed: _collapsed, ...open } = found.table;
  const grown: TableSettings = { ...open, columns: [...open.columns, column] };
  const hidden = !erRows(settings, grown).columns.some((c) => c.id === column.id);
  const next: TableSettings =
    hidden && !settings.keysOnly ? { ...grown, shown: grown.columns.length } : grown;
  return {
    settings: {
      ...settings,
      tables: settings.tables.map((t) => (t.id === table ? { ...t, table: next } : t)),
    },
    column: column.id,
  };
}

// «Таблица»: `table_N` (the first free N) with its key `id bigint PK`,
// right of the others on the grid. Null when the model is full.
export function addErTable(
  settings: ErSettings,
  newId: () => string = () => crypto.randomUUID(),
): { settings: ErSettings; table: string } | null {
  if (settings.tables.length >= MAX_ER_TABLES) return null;
  const names = new Set(settings.tables.map((t) => t.table.name));
  let n = 1;
  while (names.has(`table_${n}`)) n++;
  const right = Math.max(...settings.tables.map((t) => t.x + erTableWidth(settings, t)));
  const id = newId();
  const table: ErTable = {
    id,
    x: settings.tables.length > 0 ? Math.ceil((right + 64) / GRID) * GRID : 0,
    y: 0,
    width: TABLE_WIDTH,
    table: {
      name: `table_${n}`,
      columns: [{ id: newId(), name: "id", type: "bigint", pk: true }],
    },
  };
  return { settings: { ...settings, tables: [...settings.tables, table] }, table: id };
}

// A table gone, with the keys and relations to it.
export function removeErTable(settings: ErSettings, table: string): ErSettings {
  return parseEr({ ...settings, tables: settings.tables.filter((t) => t.id !== table) });
}

// A column gone, with the keys and relations to and from it.
export function removeErColumn(settings: ErSettings, table: string, column: string): ErSettings {
  return parseEr({
    ...settings,
    tables: settings.tables.map((t) =>
      t.id === table
        ? { ...t, table: { ...t.table, columns: t.table.columns.filter((c) => c.id !== column) } }
        : t,
    ),
  });
}

// A column one place up (-1) or down (1) in its table.
export function moveErColumn(
  settings: ErSettings,
  table: string,
  column: string,
  by: -1 | 1,
): ErSettings {
  return {
    ...settings,
    tables: settings.tables.map((t) => {
      if (t.id !== table) return t;
      const index = t.table.columns.findIndex((c) => c.id === column);
      const other = index + by;
      if (index === -1 || other < 0 || other >= t.table.columns.length) return t;
      const columns = [...t.table.columns];
      [columns[index], columns[other]] = [
        columns[other] as TableColumn,
        columns[index] as TableColumn,
      ];
      return { ...t, table: { ...t.table, columns } };
    }),
  };
}

// A column dragged onto another table's column: the first refers to the
// second (its foreign key). Null for anything else.
export function connectEr(settings: ErSettings, from: ErPick, to: ErPick): ErSettings | null {
  if (from.table === to.table || !from.column || !to.column) return null;
  return setErColumn(settings, from.table, from.column, {
    fk: { table: to.table, column: to.column },
  });
}

// «Разложить по связям»: the tables in layers by their relations (what
// refers to others on the left), on the grid.
export function arrangeEr(settings: ErSettings): ErSettings {
  const placed = layoutTables(
    settings.tables.map((t) => ({
      id: t.id,
      width: erTableWidth(settings, t),
      height: erTableHeight(settings, t.table),
      refs: settings.relations.filter((r) => r.from.table === t.id).map((r) => r.to.table),
    })),
  );
  return {
    ...settings,
    tables: settings.tables.map((t) => {
      const at = placed.get(t.id) ?? { x: t.x, y: t.y };
      return { ...t, x: snap(at.x), y: snap(at.y) };
    }),
  };
}

// --- reading it ---

// Tab's order through a model: each table, then the columns it draws.
// The next after `pick` (`back`: before), wrapping round; the first (the
// last) with nothing picked.
export function erTabPick(settings: ErSettings, pick: ErPick | null, back: boolean): ErPick | null {
  const order: ErPick[] = settings.tables.flatMap((t) => [
    { table: t.id, column: null },
    ...erRows(settings, t.table, pick?.table === t.id ? pick.column : null).columns.map((c) => ({
      table: t.id,
      column: c.id as string | null,
    })),
  ]);
  if (order.length === 0) return null;
  const index = pick
    ? order.findIndex((p) => p.table === pick.table && p.column === (pick.column ?? null))
    : -1;
  if (index === -1) return (back ? order.at(-1) : order[0]) ?? null;
  return order[(index + (back ? -1 : 1) + order.length) % order.length] ?? null;
}

// A relation as words: «client_id → dim_client» from its table, «fact_sales.
// client_id ←» into it (a table's own end without a column: its name).
export interface ErRelationRow {
  id: string;
  from: string;
  to: string;
  // «N:1», «1:1», «N:N».
  cardinality: string;
  // Into the table (not from it).
  incoming: boolean;
}

const CARDINALITY: Record<Cardinality, string> = { "n:1": "N:1", "1:1": "1:1", "n:n": "N:N" };

// The relations of a table, from it first (the panel's «Связи»).
export function erTableRelations(settings: ErSettings, table: string): ErRelationRow[] {
  const byId = new Map(settings.tables.map((t) => [t.id, t]));
  const name = (end: ErEnd, own: boolean) => {
    const t = byId.get(end.table);
    const column = t?.table.columns.find((c) => c.id === end.column);
    if (own) return column?.name ?? t?.table.name ?? "";
    return t ? (column ? `${t.table.name}.${column.name}` : t.table.name) : "";
  };
  const rows = (incoming: boolean) =>
    settings.relations
      .filter((r) =>
        incoming ? r.to.table === table && r.from.table !== table : r.from.table === table,
      )
      .map((r) => ({
        id: r.id,
        from: incoming ? name(r.from, false) : name(r.from, true),
        to: incoming ? name(r.to, true) : name(r.to, false),
        cardinality: CARDINALITY[r.cardinality],
        incoming,
      }));
  return [...rows(false), ...rows(true)];
}

// A relation's words in the outline: «client_id → dim_client» («fact_sales
// → dim_client» without columns).
export function erRelationName(settings: ErSettings, relation: ErRelation): string {
  const from = settings.tables.find((t) => t.id === relation.from.table);
  const to = settings.tables.find((t) => t.id === relation.to.table);
  const column = from?.table.columns.find((c) => c.id === relation.from.column);
  return `${column?.name ?? from?.table.name ?? ""} → ${to?.table.name ?? ""}`;
}

// --- making one ---

// A new model: one table with its key.
export function starterEr(newId: () => string = () => crypto.randomUUID()): ErSettings {
  return parseEr({
    tables: [
      {
        id: newId(),
        x: 0,
        y: 0,
        width: TABLE_WIDTH,
        table: {
          name: "table_1",
          columns: [{ id: newId(), name: "id", type: "bigint", pk: true }],
        },
      },
    ],
  });
}

// What a model read from text loses to the limits (MAX_ER_TABLES tables,
// MAX_COLUMNS columns a table), told in Russian; null: nothing.
export function erTruncation(model: DataModelSource): string | null {
  const notes: string[] = [];
  if (model.tables.length > MAX_ER_TABLES) {
    notes.push(`Взяты первые ${MAX_ER_TABLES} таблиц из ${model.tables.length}`);
  }
  const wide = model.tables
    .slice(0, MAX_ER_TABLES)
    .filter((table) => table.columns.length > MAX_COLUMNS);
  if (wide.length === 1) {
    const [table] = wide;
    notes.push(
      `в таблице «${table?.name}» — первые ${MAX_COLUMNS} колонок из ${table?.columns.length}`,
    );
  } else if (wide.length > 1) {
    notes.push(`в ${wide.length} таблицах — первые ${MAX_COLUMNS} колонок`);
  }
  if (notes.length === 0) return null;
  const text = notes.join(", ");
  return `${text[0]?.toUpperCase()}${text.slice(1)}.`;
}

// A model read from text (DDL, Mermaid erDiagram): the tables (at most
// MAX_ER_TABLES, each with at most MAX_COLUMNS columns — `erTruncation`
// tells what is left out) with new ids, a foreign key to a table and column
// of the model as its key, the relations between them; laid out by their
// relations (`arrangeEr`).
export function erFromModel(
  model: DataModelSource,
  newId: () => string = () => crypto.randomUUID(),
): ErSettings {
  const tables = model.tables.slice(0, MAX_ER_TABLES).map((table) => ({
    id: newId(),
    x: 0,
    y: 0,
    width: TABLE_WIDTH,
    table: parseTable({
      ...table,
      columns: table.columns
        .slice(0, MAX_COLUMNS)
        .map((column) => ({ ...column, fk: undefined, id: newId() })),
    }),
  }));
  const resolve = (end: RelationEnd): ErEnd | null => {
    const source = findTable(model.tables, end);
    const table = source ? tables[model.tables.indexOf(source)] : undefined;
    if (!table) return null;
    const column = end.column
      ? table.table.columns.find((c) => c.name.toLowerCase() === end.column?.toLowerCase())
      : undefined;
    return { table: table.id, ...(column && { column: column.id }) };
  };
  const relations: ErRelation[] = model.relations.flatMap((relation) => {
    const from = resolve(relation.from);
    const to = resolve(relation.to);
    if (!from || !to) return [];
    if (from.column && to.column) {
      const column = tables
        .find((t) => t.id === from.table)
        ?.table.columns.find((c) => c.id === from.column);
      if (column) column.fk = { table: to.table, column: to.column };
    }
    return [
      {
        id: newId(),
        from,
        to,
        cardinality: relation.cardinality,
        ...(relation.label && { label: relation.label }),
      },
    ];
  });
  return arrangeEr(parseEr({ tables, relations }));
}
