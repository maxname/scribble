// SQL text for a data-model object. Keep table/column identities and manual
// positions while the text changes, just as the other diagram text editors do.
import type { DataModelSource } from "../diagram/data-model";
import { parseDdl, sqlName, toDdl } from "../diagram/ddl";
import { type ErEnd, type ErSettings, erFromModel, parseEr } from "./er-diagram";
import type { TextError } from "./sequence-text";

export function erModel(settings: ErSettings): DataModelSource {
  const end = (value: ErEnd) => {
    const table = settings.tables.find((t) => t.id === value.table);
    const column = table?.table.columns.find((c) => c.id === value.column);
    return table
      ? {
          table: table.table.name,
          ...(table.table.schema && { schema: table.table.schema }),
          ...(column && { column: column.name }),
        }
      : null;
  };
  return {
    tables: settings.tables.map(({ id, table }) => ({
      name: table.name,
      ...(table.schema && { schema: table.schema }),
      columns: table.columns.map((column) => {
        const target = column.fk && end(column.fk);
        const relation = settings.relations.find(
          (r) => r.from.table === id && r.from.column === column.id,
        );
        return {
          name: column.name,
          type: column.type,
          ...(column.pk && { pk: true as const }),
          ...(relation?.cardinality === "1:1" && { unique: true as const }),
          ...(target?.column && { fk: { ...target, column: target.column } }),
        };
      }),
    })),
    relations: settings.relations.flatMap((relation) => {
      const from = end(relation.from),
        to = end(relation.to);
      return from && to
        ? [
            {
              from,
              to,
              cardinality: relation.cardinality,
              ...(relation.label && { label: relation.label }),
            },
          ]
        : [];
    }),
  };
}

export function toErDdl(settings: ErSettings): { text: string; lines: Record<string, number> } {
  const text = toDdl(erModel(settings));
  const rows = text.split("\n");
  const lines: Record<string, number> = {};
  for (const { id, table } of settings.tables) {
    const name = `${table.schema ? `${sqlName(table.schema)}.` : ""}${sqlName(table.name)}`;
    const start = rows.indexOf(`CREATE TABLE ${name} (`);
    if (start < 0) continue;
    lines[id] = start + 1;
    for (const column of table.columns) {
      const offset = rows
        .slice(start + 1)
        .findIndex((row) => row.startsWith(`    ${sqlName(column.name)} `));
      if (offset >= 0) lines[column.id] = start + offset + 2;
    }
  }
  return { text, lines };
}

export function parseErDdl(
  text: string,
  previous: ErSettings,
  newId: () => string = () => crypto.randomUUID(),
): { settings: ErSettings; errors: TextError[] } {
  if (!text.trim())
    return { settings: parseEr({ ...previous, tables: [], relations: [] }), errors: [] };
  const parsed = parseDdl(text);
  if (parsed.errors.length) return { settings: previous, errors: parsed.errors };
  if (!parsed.model.tables.length && text.replace(/--[^\n]*/g, "").trim())
    return {
      settings: previous,
      errors: [{ line: 1, message: "Не найдены определения таблиц CREATE TABLE." }],
    };
  const next = erFromModel(parsed.model, newId);
  const ids = new Map<string, string>();
  const key = (table: { name: string; schema?: string }) =>
    `${table.schema ?? ""}.${table.name}`.toLowerCase();
  const used = new Set<string>();
  const matched = next.tables.map((table, index) => {
    const exact = previous.tables.find((old) => key(old.table) === key(table.table));
    const positional = previous.tables[index];
    const old =
      exact ??
      (positional && !next.tables.some((other) => key(other.table) === key(positional.table))
        ? positional
        : undefined);
    if (!old || used.has(old.id)) return undefined;
    used.add(old.id);
    ids.set(table.id, old.id);
    const columns = new Set<string>();
    for (const [i, column] of table.table.columns.entries()) {
      const same = old.table.columns.find(
        (c) => c.name.toLowerCase() === column.name.toLowerCase(),
      );
      const at = old.table.columns[i];
      const prior =
        same ??
        (at && !table.table.columns.some((c) => c.name.toLowerCase() === at.name.toLowerCase())
          ? at
          : undefined);
      if (prior && !columns.has(prior.id)) {
        columns.add(prior.id);
        ids.set(column.id, prior.id);
      }
    }
    return old;
  });
  const remap = (end: ErEnd): ErEnd => ({
    table: ids.get(end.table) ?? end.table,
    ...(end.column && { column: ids.get(end.column) ?? end.column }),
  });
  const tables = next.tables.map((table, index) => ({
    ...table,
    id: ids.get(table.id) ?? table.id,
    ...(matched[index] && {
      x: matched[index].x,
      y: matched[index].y,
      width: matched[index].width,
    }),
    table: {
      ...table.table,
      columns: table.table.columns.map((column) => ({
        ...column,
        id: ids.get(column.id) ?? column.id,
        ...(column.fk && {
          fk: {
            table: ids.get(column.fk.table) ?? column.fk.table,
            column: ids.get(column.fk.column) ?? column.fk.column,
          },
        }),
      })),
    },
  }));
  const relations = next.relations.map((relation) => {
    const from = remap(relation.from),
      to = remap(relation.to);
    const old = previous.relations.find(
      (r) =>
        r.from.table === from.table &&
        r.from.column === from.column &&
        r.to.table === to.table &&
        r.to.column === to.column,
    );
    return {
      ...relation,
      from,
      to,
      ...(old && { id: old.id, ...(old.label && { label: old.label }) }),
    };
  });
  // SQL has no equivalent for a table-level Mermaid relation. Its comment
  // remains informational; editing a column must not silently delete it.
  relations.push(...previous.relations.filter((r) => !r.from.column));
  return { settings: parseEr({ ...previous, tables, relations }), errors: [] };
}
