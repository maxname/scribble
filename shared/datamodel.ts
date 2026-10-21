// A data model is one object on a sheet (the spec's 2.9, decision R2): a
// `datamodel` node whose `er` field holds its tables — each with an id, a
// position from the object's top-left corner past its padding, a width and
// its columns — and the relations between them (src/canvas/er-diagram.ts
// reads, lays out and edits it). Shared with the server, which converts
// stored pages (page-schema.ts) before anyone reads them.
import type { MigrationContext } from "./page-schema.ts";

// Between the object's box and its tables (world px at scale 1): one grid
// step, so tables on the grid keep the object's corner on it.
export const DATAMODEL_PAD = 16;

// A data-model object's name (its `text`).
export const DATAMODEL_NAME = "Модель данных";

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

interface Legacy {
  id: string;
  box: { x: number; y: number; width: number; height: number };
  table: Record<string, unknown>;
}

// Before data models were one object, a table was a node of its own (type
// `table`: a box, `table` {name, schema, columns, collapsed, shown}, a
// column's `fk` naming another table node and its column). Now the tables
// of a sheet are one `datamodel` object:
// - one per holder — the table's top-level frame (the outermost frame up its
//   `parent` chain), else the page —, its id `stableId("<holder>/datamodel")`,
//   in the z-order where the holder's first table was, in that frame;
// - its box is the tables' bounding box and its padding; each table keeps its
//   id, columns, folding and how many columns show, its position now from
//   the object's corner (world positions unchanged), its width;
// - a foreign key to a table of another holder is dropped (its column stays a
//   plain one): it would point out of the object;
// - lines bound to a table are bound to the object (its side automatic, no
//   port), and a line between two tables of one object becomes a relation of
//   it (no columns, many-to-one, its words as the label) — bound to one
//   object at both ends it would have nowhere to go; one from a table to
//   itself goes;
// - stickers attached to a table and callouts about one are about the object;
// - the old table nodes go.
// Deterministic and idempotent (nothing to do once no `table` node is left);
// two replicas converting at once make the same object, which merges.
export function tablesIntoDataModels(ctx: MigrationContext): void {
  const listed = ctx.list();
  const byId = new Map(listed);
  const tables = listed.filter(([, node]) => node.get("type") === "table");
  if (tables.length === 0) return;
  // The outermost frame up a node's parents (a cycle stops where it closes).
  const holderOf = (node: { get(key: string): unknown }): string | null => {
    let holder: string | null = null;
    const seen = new Set<string>();
    for (let up = node.get("parent"); typeof up === "string" && !seen.has(up); ) {
      seen.add(up);
      const parent = byId.get(up);
      if (!parent) break;
      if (parent.get("type") === "frame") holder = up;
      up = parent.get("parent");
    }
    return holder;
  };
  // The holders' tables, in z-order (the holders in the order of their first).
  const groups = new Map<string, { holder: string | null; tables: Legacy[]; first: string }>();
  const modelOf = new Map<string, string>();
  for (const [id, node] of tables) {
    const holder = holderOf(node);
    const key = holder ?? "page";
    const [x, y, width, height] = ["x", "y", "width", "height"].map((k) => node.get(k));
    if (!(finite(x) && finite(y) && finite(width) && finite(height) && width > 0 && height > 0)) {
      // Never drawn (readNodes dropped it): nothing to keep.
      continue;
    }
    const group = groups.get(key) ?? { holder, tables: [], first: id };
    group.tables.push({ id, box: { x, y, width, height }, table: record(node.get("table")) });
    groups.set(key, group);
    modelOf.set(id, ctx.stableId(`${key}/datamodel`));
  }
  // Lines between two tables of one object: its relations.
  const joined = new Map<string, Record<string, unknown>[]>();
  const dropped = new Set<string>();
  for (const [id, node] of listed) {
    if (node.get("type") !== "line") continue;
    const start = record(node.get("startBinding")).nodeId;
    const end = record(node.get("endBinding")).nodeId;
    if (typeof start !== "string" || typeof end !== "string") continue;
    const model = modelOf.get(start);
    if (!model || model !== modelOf.get(end)) continue;
    dropped.add(id);
    if (start === end) continue;
    const text = node.get("text");
    joined.set(model, [
      ...(joined.get(model) ?? []),
      {
        id: ctx.stableId(`${id}/relation`),
        from: { table: start },
        to: { table: end },
        cardinality: "n:1",
        ...(typeof text === "string" && text.trim() && { label: text.trim().slice(0, 200) }),
      },
    ]);
  }
  for (const [key, group] of groups) {
    const model = ctx.stableId(`${key}/datamodel`);
    const inside = new Map(group.tables.map((table) => [table.id, table]));
    const left = Math.min(...group.tables.map((table) => table.box.x));
    const top = Math.min(...group.tables.map((table) => table.box.y));
    const right = Math.max(...group.tables.map((table) => table.box.x + table.box.width));
    const bottom = Math.max(...group.tables.map((table) => table.box.y + table.box.height));
    const er = {
      tables: group.tables.map(({ id, box, table }) => ({
        id,
        x: box.x - left,
        y: box.y - top,
        width: box.width,
        table: {
          ...table,
          columns: (Array.isArray(table.columns) ? table.columns : []).map((value) => {
            const column = record(value);
            const fk = record(column.fk);
            const target = typeof fk.table === "string" ? inside.get(fk.table) : undefined;
            const columns = Array.isArray(target?.table.columns) ? target.table.columns : [];
            if (!column.fk || columns.some((other) => record(other).id === fk.column)) {
              return column;
            }
            const { fk: _fk, ...plain } = column;
            return plain;
          }),
        },
      })),
      relations: joined.get(model) ?? [],
      notation: "crow",
      showTypes: true,
      keysOnly: false,
    };
    ctx.add(
      model,
      {
        type: "datamodel",
        x: left - DATAMODEL_PAD,
        y: top - DATAMODEL_PAD,
        width: right - left + 2 * DATAMODEL_PAD,
        height: bottom - top + 2 * DATAMODEL_PAD,
        er,
        text: DATAMODEL_NAME,
        ...(group.holder && { parent: group.holder }),
      },
      group.first,
    );
  }
  // What pointed at a table points at its object.
  for (const [id, node] of listed) {
    if (dropped.has(id) || modelOf.has(id)) continue;
    const patch: Record<string, unknown> = {};
    for (const key of ["startBinding", "endBinding"]) {
      const binding = record(node.get(key));
      const model = typeof binding.nodeId === "string" ? modelOf.get(binding.nodeId) : undefined;
      if (model) patch[key] = { nodeId: model, side: null };
    }
    for (const [key, field] of [
      ["note", "attached"],
      ["callout", "target"],
    ] as const) {
      const value = record(node.get(key));
      const model = typeof value[field] === "string" ? modelOf.get(value[field]) : undefined;
      if (model) patch[key] = { ...value, [field]: model };
    }
    if (Object.keys(patch).length > 0) ctx.write(id, patch);
  }
  for (const id of dropped) ctx.remove(id);
  for (const [id] of tables) ctx.remove(id);
}
