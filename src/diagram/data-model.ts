// A data model read from text (pure): SQL DDL (`ddl.ts`) or a Mermaid
// `erDiagram` (`er-mermaid.ts`), before it becomes a data-model object on the
// canvas — tables with typed columns, primary, unique and foreign keys, and
// the relations between them. The relations are derived from the foreign
// keys (`relationsFromKeys`), plus relations a Mermaid diagram draws without
// a key column.
import type { DiagramError } from "./model";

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

// A statement or a line that was read past: a CREATE INDEX, a COMMENT ON, a
// CHECK, a foreign key whose column can't be told.
export interface SkippedPart {
  // 1-based line of the source.
  line: number;
  what: string;
}

export interface DataModelParse {
  model: DataModelSource;
  errors: DiagramError[];
  skipped: SkippedPart[];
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

export function findColumn(table: DataTable, name: string): DataColumn | undefined {
  return table.columns.find((c) => same(c.name, name));
}

// Whether a key column makes its relation one-to-one: it is unique, or it is
// the whole primary key.
export function oneToOne(table: DataTable, column: DataColumn): boolean {
  return !!column.unique || (!!column.pk && table.columns.filter((c) => c.pk).length === 1);
}

// A key for a table's column in `labels`.
export function columnKey(table: DataTable, column: string): string {
  return `${(table.schema ?? "").toLowerCase()}.${table.name.toLowerCase()}.${column.toLowerCase()}`;
}

const end = (table: string, schema: string | undefined, column: string): RelationEnd => ({
  table,
  ...(schema !== undefined && { schema }),
  column,
});

// A relation per foreign key column, in the tables' and columns' order:
// from the column to the column it refers to, one-to-one when the column is
// unique (see `oneToOne`), else many-to-one; `labels` by `columnKey`.
export function relationsFromKeys(
  tables: readonly DataTable[],
  labels?: ReadonlyMap<string, string>,
): DataRelation[] {
  const relations: DataRelation[] = [];
  for (const table of tables) {
    for (const column of table.columns) {
      if (!column.fk) continue;
      const label = labels?.get(columnKey(table, column.name));
      relations.push({
        from: end(table.name, table.schema, column.name),
        to: end(column.fk.table, column.fk.schema, column.fk.column),
        cardinality: oneToOne(table, column) ? "1:1" : "n:1",
        ...(label && { label }),
      });
    }
  }
  return relations;
}

// A model whose relations are its keys' (and `extra` ones without a key).
export function dataModel(
  tables: DataTable[],
  extra: readonly DataRelation[] = [],
): DataModelSource {
  return { tables, relations: [...relationsFromKeys(tables), ...extra] };
}

// «Строка 3: …» with a long quote cut.
export const quote = (text: string, max = 40) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;
