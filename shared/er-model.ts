// A data model without its drawing (pure, shared by the canvas and the
// server): the tables and relations a `datamodel` node keeps in its `er`
// (shared/datamodel.ts), read from untrusted data, and the model as SQL —
// the text of the card «Модель данных · DDL» beside the object, which the
// agent reads in the page's description too (server/agent/page-text.ts), so
// what it writes back reads like what it saw. src/canvas/er-diagram.ts adds
// the places and the layout; src/canvas/er-text.ts reads the text back.

// --- a model read from text (src/diagram/data-model.ts) ---

// A column of a table (a table of a schema, when the source names one).
export interface DataRef {
  table: string;
  schema?: string;
  column: string;
}

export interface DataColumn {
  name: string;
  // As written («numeric(14,2)», «timestamp with time zone», «text[]»).
  type: string;
  pk?: true;
  // The column it refers to.
  fk?: DataRef;
  // false: NOT NULL. Absent: may be null (SQL's default) or not said; a
  // primary key column never has it (it is never null).
  nullable?: boolean;
  // A one-column UNIQUE key (Mermaid «UK»).
  unique?: true;
}

export interface DataTable {
  name: string;
  schema?: string;
  columns: DataColumn[];
}

// «n:1»: many `from` rows to one `to` row (a foreign key goes from the
// many side); «1:1»; «n:n» (a Mermaid relation only).
export type Cardinality = "n:1" | "1:1" | "n:n";

// A table, and its column when the relation comes from a key; a Mermaid
// relation without a key column joins the tables themselves.
export interface RelationEnd {
  table: string;
  schema?: string;
  column?: string;
}

export interface DataRelation {
  from: RelationEnd;
  to: RelationEnd;
  cardinality: Cardinality;
  // A Mermaid relation's words.
  label?: string;
}

export interface DataModelSource {
  tables: DataTable[];
  relations: DataRelation[];
}

const same = (a: string | undefined, b: string | undefined) =>
  (a ?? "").toLowerCase() === (b ?? "").toLowerCase();

// The table a reference means: by schema and name when it has a schema, else
// by name — in `schema` (the referring table's) first, then one without a
// schema or in «public», then the only one so named. Names compare ignoring
// case, as unquoted SQL names do.
export function findTable(
  tables: readonly DataTable[],
  ref: { table: string; schema?: string },
  schema?: string,
): DataTable | undefined {
  const named = tables.filter((t) => same(t.name, ref.table));
  if (ref.schema !== undefined) return named.find((t) => same(t.schema, ref.schema));
  return (
    named.find((t) => same(t.schema, schema)) ??
    named.find((t) => t.schema === undefined || same(t.schema, "public")) ??
    (named.length === 1 ? named[0] : undefined)
  );
}

// --- the model as stored ---

export interface TableColumn {
  id: string;
  name: string;
  type: string;
  pk?: true;
  // The referenced column: a table of the model and its column.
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

// What the text needs of a model: its tables by id and its relations
// (src/canvas/er-diagram.ts `ErSettings` is one).
export interface ErModel {
  tables: readonly { id: string; table: TableSettings }[];
  relations: readonly ErRelation[];
}

export const MAX_COLUMNS = 200;
export const MAX_ER_TABLES = 100;
export const MAX_ER_RELATIONS = 1000;

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
const idOf = (v: unknown) => (typeof v === "string" ? v.slice(0, 100) : "");
const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
const columnKey = (table: string, column: string) => `${table}\u0000${column}`;

// A table's settings as stored: columns with ids (no repeats), at most
// MAX_COLUMNS; a foreign key is kept as it is (the model drops the ones
// pointing nowhere: `parseErModel`).
export function parseTable(value: unknown): TableSettings {
  const raw = record(value);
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

// The model as stored (anything else read as an empty model): tables with
// unique ids (at most MAX_ER_TABLES), foreign keys only to columns of the
// model, relations only between its tables and columns; a foreign key no
// relation starts from gets one (`fk:<table>:<column>`, many-to-one: how
// tables made before relations were kept carry theirs). `place` reads what
// else a table keeps from its stored row (the canvas: its place and width).
export function parseErModel<T extends object>(
  value: unknown,
  place: (row: Record<string, unknown>) => T,
): { tables: ({ id: string; table: TableSettings } & T)[]; relations: ErRelation[] } {
  const raw = record(value);
  const seen = new Set<string>();
  const tables: ({ id: string; table: TableSettings } & T)[] = [];
  for (const item of Array.isArray(raw.tables) ? raw.tables.slice(0, MAX_ER_TABLES) : []) {
    const row = record(item);
    const id = idOf(row.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    tables.push({ ...place(row), id, table: parseTable(row.table) });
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
  return { tables, relations };
}

// --- SQL ---

// PostgreSQL's reserved words, and the ones the reader (src/diagram/ddl.ts)
// takes as a line's keyword: quoted when they are names.
const RESERVED = new Set(
  (
    "all analyse analyze and any array as asc asymmetric both case cast check collate column " +
    "constraint create current_catalog current_date current_role current_time current_timestamp " +
    "current_user default deferrable desc distinct do else end except false fetch for foreign " +
    "from grant group having in initially intersect into lateral leading limit localtime " +
    "localtimestamp not null offset on only or order placing primary references returning " +
    "select session_user some symmetric table then to trailing true union unique user using " +
    "variadic when where window with key index fulltext spatial like exclude period go"
  ).split(" "),
);

// A name as PostgreSQL needs it: bare when lower case and plain, else quoted.
export function sqlName(name: string): string {
  return /^[a-z_][a-z0-9_$]*$/.test(name) && !RESERVED.has(name)
    ? name
    : `"${name.replace(/"/g, '""')}"`;
}

const tableName = (t: { name: string; schema?: string }) =>
  t.schema !== undefined ? `${sqlName(t.schema)}.${sqlName(t.name)}` : sqlName(t.name);

// The model as PostgreSQL: a CREATE TABLE per table in order, a one-column
// primary key and NOT NULL / UNIQUE on their columns, a composite primary
// key and the foreign keys as table constraints — a key to a table further
// on as ALTER TABLE at the end, so the script runs as it is. Relations
// without a key are noted in comments. A column without a type gets «text».
export function toDdl(model: DataModelSource): string {
  const blocks: string[] = [];
  const later: string[] = [];
  model.tables.forEach((table, index) => {
    const keys = table.columns.filter((col) => col.pk);
    const lines = table.columns.map((col) => {
      let line = `    ${sqlName(col.name)} ${col.type.trim() || "text"}`;
      if (col.pk && keys.length === 1) line += " PRIMARY KEY";
      if (col.nullable === false && !col.pk) line += " NOT NULL";
      if (col.unique && !(col.pk && keys.length === 1)) line += " UNIQUE";
      return line;
    });
    if (keys.length > 1)
      lines.push(`    PRIMARY KEY (${keys.map((k) => sqlName(k.name)).join(", ")})`);
    for (const col of table.columns) {
      if (!col.fk) continue;
      const target = findTable(model.tables, col.fk, table.schema);
      const ref = tableName({ name: col.fk.table, schema: col.fk.schema });
      const key = `FOREIGN KEY (${sqlName(col.name)}) REFERENCES ${ref} (${sqlName(col.fk.column)})`;
      if (target && model.tables.indexOf(target) > index) {
        later.push(`ALTER TABLE ${tableName(table)} ADD ${key};`);
      } else lines.push(`    ${key}`);
    }
    blocks.push(`CREATE TABLE ${tableName(table)} (\n${lines.join(",\n")}\n);`);
  });
  if (later.length > 0) blocks.push(later.join("\n"));
  const loose = model.relations.filter((r) => r.from.column === undefined);
  if (loose.length > 0) {
    blocks.push(
      loose
        .map(
          (r) =>
            `-- Связь без внешнего ключа: ${r.from.table} ${r.cardinality} ${r.to.table}${r.label ? ` «${r.label}»` : ""}`,
        )
        .join("\n"),
    );
  }
  return `${blocks.join("\n\n")}\n`;
}

// --- the model as SQL ---
//
// What DDL cannot say — a relation without a foreign key (a Mermaid one
// between whole tables, a column's to a table), many-to-many, a cardinality
// its key does not give, a second relation from one column — is written as
// a comment line (src/canvas/er-text.ts reads it back):
//   -- Связь: dm.orders(customer_id) n:n customers(id) «places»

export const RELATION_NOTE = "-- Связь:";

// Whether DDL says a relation by itself: the foreign key of its «from»
// column, to its «to» column, many-to-one (one-to-one: the column is UNIQUE)
// unless the column is the whole primary key — read back, that one is
// one-to-one — and the first relation from that column.
function expressed(model: ErModel): Set<string> {
  const said = new Set<string>();
  const keys = new Set<string>();
  for (const relation of model.relations) {
    const { from, to } = relation;
    if (!from.column || !to.column) continue;
    const table = model.tables.find((t) => t.id === from.table);
    const column = table?.table.columns.find((c) => c.id === from.column);
    const key = `${from.table}/${from.column}`;
    if (
      !table ||
      !column?.fk ||
      column.fk.table !== to.table ||
      column.fk.column !== to.column ||
      relation.cardinality === "n:n" ||
      keys.has(key)
    ) {
      continue;
    }
    const wholeKey = column.pk && table.table.columns.filter((c) => c.pk).length === 1;
    if (relation.cardinality === "n:1" && wholeKey) continue;
    keys.add(key);
    said.add(relation.id);
  }
  return said;
}

// The model's tables as a DataModelSource (their foreign keys; a column whose
// key's relation is one-to-one is UNIQUE), no relations of their own.
function erTables(model: ErModel, said: ReadonlySet<string>): DataModelSource {
  const unique = new Set(
    model.relations
      .filter((r) => said.has(r.id) && r.cardinality === "1:1")
      .map((r) => `${r.from.table}/${r.from.column}`),
  );
  const byId = new Map(model.tables.map((t) => [t.id, t]));
  return {
    tables: model.tables.map(
      ({ id, table }): DataTable => ({
        name: table.name,
        ...(table.schema && { schema: table.schema }),
        columns: table.columns.map((column) => {
          const target = column.fk && byId.get(column.fk.table);
          const to = target?.table.columns.find((c) => c.id === column.fk?.column);
          return {
            name: column.name,
            type: column.type,
            ...(column.pk && { pk: true as const }),
            ...(unique.has(`${id}/${column.id}`) && { unique: true as const }),
            ...(target &&
              to && {
                fk: {
                  table: target.table.name,
                  ...(target.table.schema && { schema: target.table.schema }),
                  column: to.name,
                },
              }),
          };
        }),
      }),
    ),
    relations: [],
  };
}

// A relation's end in a comment: `schema.table(column)`.
function endText(model: ErModel, end: ErEnd): string | null {
  const table = model.tables.find((t) => t.id === end.table);
  if (!table) return null;
  const column = table.table.columns.find((c) => c.id === end.column);
  const name = `${table.table.schema ? `${sqlName(table.table.schema)}.` : ""}${sqlName(table.table.name)}`;
  return column ? `${name}(${sqlName(column.name)})` : name;
}

// The model as SQL, and the line of every table, column and relation
// comment (1-based) for the card's caret.
export function toErDdl(model: ErModel): { text: string; lines: Record<string, number> } {
  const said = expressed(model);
  const notes = model.relations.flatMap((relation) => {
    if (said.has(relation.id)) return [];
    const from = endText(model, relation.from);
    const to = endText(model, relation.to);
    if (!from || !to) return [];
    const label = relation.label ? ` «${relation.label.replace(/[«»\n]/g, "")}»` : "";
    return [
      { id: relation.id, line: `${RELATION_NOTE} ${from} ${relation.cardinality} ${to}${label}` },
    ];
  });
  const ddl = model.tables.length > 0 ? toDdl(erTables(model, said)) : "";
  const text =
    notes.length > 0
      ? `${ddl}${ddl ? "\n" : ""}${notes.map((note) => note.line).join("\n")}\n`
      : ddl;
  const rows = text.split("\n");
  const lines: Record<string, number> = {};
  for (const { id, table } of model.tables) {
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
  for (const note of notes) {
    const at = rows.indexOf(note.line);
    if (at >= 0) lines[note.id] = at + 1;
  }
  return { text, lines };
}
