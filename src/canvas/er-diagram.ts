// A data model is one canvas object. Internal table coordinates are local
// to its origin; foreign keys and relations refer only to internal ids.
import { type Cardinality, type DataModelSource, findTable } from "../diagram/data-model";
import {
  layoutTables,
  MAX_COLUMNS,
  parseTable,
  TABLE_HEADER,
  TABLE_ROW,
  TABLE_WIDTH,
  type TableColumn,
  type TableSettings,
} from "./er";
import type { Box, Point } from "./geometry";

export interface ErTable {
  id: string;
  x: number;
  y: number;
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
export interface ErPick {
  table: string;
  column: string | null;
}
export type ErColumnPatch = {
  name?: string;
  type?: string;
  pk?: boolean;
  fk?: { table: string; column: string } | null;
};
export const MAX_ER_TABLES = 100;
export const ER_PAD = 24;
const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
const idOf = (v: unknown) => (typeof v === "string" ? v.slice(0, 100) : "");
const position = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100000, v)) : 0;

export function parseEr(value: unknown): ErSettings {
  const raw = record(value);
  const seen = new Set<string>();
  const tables: ErTable[] = [];
  for (const item of Array.isArray(raw.tables) ? raw.tables.slice(0, MAX_ER_TABLES) : []) {
    const row = record(item),
      id = idOf(row.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    tables.push({
      id,
      x: position(row.x),
      y: position(row.y),
      width: Math.max(TABLE_WIDTH, Math.min(1000, position(row.width) || TABLE_WIDTH)),
      table: parseTable(row.table),
    });
  }
  const byId = new Map(tables.map((t) => [t.id, t]));
  for (const table of tables)
    table.table.columns = table.table.columns.map((column) => {
      const target = column.fk && byId.get(column.fk.table);
      if (!column.fk || target?.table.columns.some((c) => c.id === column.fk?.column))
        return column;
      const { fk: _fk, ...plain } = column;
      return plain;
    });
  const relations: ErRelation[] = [];
  const relSeen = new Set<string>();
  const end = (v: unknown): ErEnd | null => {
    const e = record(v),
      table = byId.get(idOf(e.table)),
      column = idOf(e.column);
    return table && (!column || table.table.columns.some((c) => c.id === column))
      ? { table: table.id, ...(column && { column }) }
      : null;
  };
  for (const item of Array.isArray(raw.relations) ? raw.relations.slice(0, 1000) : []) {
    const row = record(item),
      id = idOf(row.id),
      from = end(row.from),
      to = end(row.to);
    if (!id || relSeen.has(id) || !from || !to) continue;
    relSeen.add(id);
    relations.push({
      id,
      from,
      to,
      cardinality: row.cardinality === "1:1" || row.cardinality === "n:n" ? row.cardinality : "n:1",
      ...(typeof row.label === "string" && { label: row.label.slice(0, 200) }),
    });
  }
  // Legacy tables store their relations in the FK itself. Preserve those
  // when converting and never draw two copies of the same relation.
  for (const table of tables)
    for (const column of table.table.columns) {
      if (
        !column.fk ||
        relations.some((r) => r.from.table === table.id && r.from.column === column.id)
      )
        continue;
      relations.push({
        id: `fk:${table.id}:${column.id}`,
        from: { table: table.id, column: column.id },
        to: column.fk,
        cardinality: "n:1",
      });
    }
  return {
    tables,
    relations,
    notation: raw.notation === "uml" ? "uml" : "crow",
    showTypes: raw.showTypes !== false,
    keysOnly: raw.keysOnly === true,
  };
}

export function erColumns(settings: ErSettings, table: ErTable): TableColumn[] {
  return settings.keysOnly ? table.table.columns.filter((c) => c.pk || c.fk) : table.table.columns;
}
export function erTableHeight(settings: ErSettings, table: ErTable): number {
  return TABLE_HEADER + Math.max(1, erColumns(settings, table).length) * TABLE_ROW;
}
export function layoutEr(settings: ErSettings, origin: Point = { x: 0, y: 0 }) {
  const tables = settings.tables.map((table) => ({
    ...table,
    box: {
      x: origin.x + ER_PAD + table.x,
      y: origin.y + ER_PAD + table.y,
      width: table.width,
      height: erTableHeight(settings, table),
    },
  }));
  return {
    tables,
    width: Math.max(320, ...tables.map((t) => t.box.x - origin.x + t.box.width + ER_PAD)),
    height: Math.max(180, ...tables.map((t) => t.box.y - origin.y + t.box.height + ER_PAD)),
  };
}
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
export function erFromTables(
  tables: readonly { id: string; x: number; y: number; width: number; table?: TableSettings }[],
): ErSettings {
  const left = Math.min(0, ...tables.map((t) => t.x)),
    top = Math.min(0, ...tables.map((t) => t.y));
  const originX = tables.length ? Math.min(...tables.map((t) => t.x)) : left;
  const originY = tables.length ? Math.min(...tables.map((t) => t.y)) : top;
  return parseEr({ tables: tables.map((t) => ({ ...t, x: t.x - originX, y: t.y - originY })) });
}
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
  const resolve = (end: { table: string; schema?: string; column?: string }): ErEnd | null => {
    const source = findTable(model.tables, end),
      index = source ? model.tables.indexOf(source) : -1;
    const table = tables[index];
    if (!table) return null;
    const column = end.column
      ? table.table.columns.find((c) => c.name.toLowerCase() === end.column?.toLowerCase())
      : undefined;
    return { table: table.id, ...(column && { column: column.id }) };
  };
  const relations: ErRelation[] = model.relations.flatMap((relation) => {
    const from = resolve(relation.from),
      to = resolve(relation.to);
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
  const settings = parseEr({ tables, relations });
  return arrangeEr(settings);
}
export function arrangeEr(settings: ErSettings): ErSettings {
  const placed = layoutTables(
    settings.tables.map((t) => ({
      id: t.id,
      width: t.width,
      height: erTableHeight(settings, t),
      refs: settings.relations.filter((r) => r.from.table === t.id).map((r) => r.to.table),
    })),
  );
  return { ...settings, tables: settings.tables.map((t) => ({ ...t, ...placed.get(t.id) })) };
}
export function erHit(settings: ErSettings, origin: Point, point: Point): ErPick | null {
  for (const table of layoutEr(settings, origin).tables.toReversed()) {
    const b = table.box;
    if (point.x < b.x || point.x > b.x + b.width || point.y < b.y || point.y > b.y + b.height)
      continue;
    const index = Math.floor((point.y - b.y - TABLE_HEADER) / TABLE_ROW);
    return { table: table.id, column: erColumns(settings, table)[index]?.id ?? null };
  }
  return null;
}
export function erRelationPath(settings: ErSettings, relation: ErRelation, origin: Point): Point[] {
  const laid = layoutEr(settings, origin);
  const from = laid.tables.find((t) => t.id === relation.from.table),
    to = laid.tables.find((t) => t.id === relation.to.table);
  if (!from || !to) return [];
  const y = (table: ErTable & { box: Box }, column?: string) => {
    const index = erColumns(settings, table).findIndex((c) => c.id === column);
    return table.box.y + (index < 0 ? TABLE_HEADER / 2 : TABLE_HEADER + (index + 0.5) * TABLE_ROW);
  };
  const right = to.box.x > from.box.x + from.box.width;
  const a = { x: from.box.x + from.box.width, y: y(from, relation.from.column) };
  const b = { x: right ? to.box.x : to.box.x + to.box.width, y: y(to, relation.to.column) };
  const mid = right ? (a.x + b.x) / 2 : Math.max(a.x, b.x) + 32;
  return [a, { x: mid, y: a.y }, { x: mid, y: b.y }, b];
}
