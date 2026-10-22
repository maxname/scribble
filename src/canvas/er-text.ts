// A data model as SQL (pure; the card «Модель данных · DDL» beside the
// object): written from the model (shared/er-model.ts `toErDdl`) and read
// back into it keeping the tables' and columns' ids, places and widths while
// the text changes, as the other diagrams' texts do. What DDL cannot say — a relation without a foreign key
// (a Mermaid one between whole tables, a column's to a table), many-to-many,
// a cardinality its key does not give, a second relation from one column —
// is written as a comment line and read back from it:
//   -- Связь: dm.orders(customer_id) n:n customers(id) «places»
import type { DataModelParse } from "../diagram/data-model";
import { parseDdl } from "../diagram/ddl";
import { parseMermaidEr } from "../diagram/er-mermaid";
import {
  type ErEnd,
  type ErRelation,
  type ErSettings,
  erFromModel,
  erTruncation,
  parseEr,
} from "./er-diagram";
import type { TextError } from "./sequence-text";

// The model as SQL, and the line of every table, column and relation
// comment for the card's caret (shared with the server, which gives the
// agent the same text: shared/er-model.ts).
export { toErDdl } from "@shared/er-model";

// A name in a comment: a quoted SQL name or a bare one.
const NAME = String.raw`"(?:[^"]|"")*"|[^\s.()"«»]+`;
const END = String.raw`((?:${NAME})(?:\.(?:${NAME}))?)(?:\((${NAME})\))?`;
const NOTE = new RegExp(
  String.raw`^--\s*Связь:\s*${END}\s+(n:1|1:1|n:n)\s+${END}(?:\s+«([^»]*)»)?\s*$`,
);
const unquote = (name: string) =>
  name.startsWith('"') ? name.slice(1, -1).replaceAll('""', '"') : name;
const splitName = (text: string): { schema?: string; name: string } => {
  const parts = text.match(new RegExp(NAME, "g")) ?? [];
  return parts.length > 1
    ? { schema: unquote(parts[0] as string), name: unquote(parts[1] as string) }
    : { name: unquote(parts[0] ?? "") };
};

// The relation comments of a text (see the top), their ends by name.
function readNotes(text: string): {
  from: { table: { schema?: string; name: string }; column?: string };
  to: { table: { schema?: string; name: string }; column?: string };
  cardinality: ErRelation["cardinality"];
  label?: string;
}[] {
  return text.split("\n").flatMap((row) => {
    const match = NOTE.exec(row.trim());
    if (!match) return [];
    const [, fromTable, fromColumn, cardinality, toTable, toColumn, label] = match;
    return [
      {
        from: {
          table: splitName(fromTable as string),
          ...(fromColumn && { column: unquote(fromColumn) }),
        },
        to: { table: splitName(toTable as string), ...(toColumn && { column: unquote(toColumn) }) },
        cardinality: cardinality as ErRelation["cardinality"],
        ...(label?.trim() && { label: label.trim() }),
      },
    ];
  });
}

// SQL typed into the card, read into the model: tables and columns matched
// to the old ones by name (else by place, when that one's name is gone) keep
// their ids, places and widths; relations keep their ids and words; the
// relation comments come back. A text with errors changes nothing (the
// errors are told); an empty one too — it is being retyped. `notice`: what
// the limits left out (`erTruncation`).
export function parseErDdl(
  text: string,
  previous: ErSettings,
  newId: () => string = () => crypto.randomUUID(),
): ErTextResult {
  return readErText(text, parseDdl, "Не найдены определения таблиц CREATE TABLE.", previous, newId);
}

// A Mermaid erDiagram read into the model the same way (the agent rewrites
// a model with one: src/agent/edits.ts): tables and columns keep their ids,
// places and widths by name, relations theirs by their ends; Mermaid says
// the relations without keys itself.
export function parseErMermaid(
  text: string,
  previous: ErSettings,
  newId: () => string = () => crypto.randomUUID(),
): ErTextResult {
  return readErText(text, parseMermaidEr, "Не найдены таблицы erDiagram.", previous, newId);
}

export interface ErTextResult {
  settings: ErSettings;
  errors: TextError[];
  notice: string | null;
}

function readErText(
  text: string,
  parse: (text: string) => DataModelParse,
  empty: string,
  previous: ErSettings,
  newId: () => string,
): ErTextResult {
  if (!text.trim()) return { settings: previous, errors: [], notice: null };
  const parsed = parse(text);
  if (parsed.errors.length) return { settings: previous, errors: parsed.errors, notice: null };
  if (!parsed.model.tables.length)
    return { settings: previous, errors: [{ line: 1, message: empty }], notice: null };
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
  const tables = next.tables.map((table, index) => {
    const old = matched[index];
    return {
      ...table,
      id: ids.get(table.id) ?? table.id,
      ...(old && { x: old.x, y: old.y, width: old.width }),
      table: {
        ...table.table,
        ...(old?.table.collapsed && { collapsed: true as const }),
        ...(old?.table.shown && { shown: old.table.shown }),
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
    };
  });
  const same = (a: ErRelation, b: { from: ErEnd; to: ErEnd }) =>
    a.from.table === b.from.table &&
    a.from.column === b.from.column &&
    a.to.table === b.to.table &&
    a.to.column === b.to.column;
  let relations: ErRelation[] = next.relations.map((relation) => {
    const from = remap(relation.from);
    const to = remap(relation.to);
    const old = previous.relations.find((r) => same(r, { from, to }));
    return {
      ...relation,
      from,
      to,
      ...(old && { id: old.id, ...(old.label && { label: old.label }) }),
    };
  });
  // The comments: by the names of the tables and columns read.
  const find = (end: { table: { schema?: string; name: string }; column?: string }) => {
    const table = tables.find((t) => key(t.table) === key(end.table));
    if (!table) return null;
    if (!end.column) return { table: table.id };
    const column = table.table.columns.find(
      (c) => c.name.toLowerCase() === end.column?.toLowerCase(),
    );
    return column ? { table: table.id, column: column.id } : null;
  };
  const taken = new Set<string>();
  for (const note of readNotes(text)) {
    const from = find(note.from);
    const to = find(note.to);
    if (!from || !to) continue;
    const ends = { from, to };
    const old = previous.relations.find((r) => same(r, ends) && !taken.has(r.id));
    // It says more than the key it repeats (its cardinality, its words).
    const keyed = relations.findIndex((r) => same(r, ends) && !taken.has(r.id));
    const relation: ErRelation = {
      id: old?.id ?? (keyed >= 0 ? (relations[keyed] as ErRelation).id : newId()),
      ...ends,
      cardinality: note.cardinality,
      ...(note.label && { label: note.label }),
    };
    taken.add(relation.id);
    if (keyed >= 0) relations = relations.map((r, i) => (i === keyed ? relation : r));
    else relations.push(relation);
  }
  return {
    settings: parseEr({ ...previous, tables, relations }),
    errors: [],
    notice: erTruncation(parsed.model),
  };
}
