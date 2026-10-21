// A data model read from text (pure): SQL DDL (`ddl.ts`) or a Mermaid
// `erDiagram` (`er-mermaid.ts`), before it becomes a data-model object on the
// canvas — tables with typed columns, primary, unique and foreign keys, and
// the relations between them. The relations are derived from the foreign
// keys (`relationsFromKeys`), plus relations a Mermaid diagram draws without
// a key column.
import type {
  DataColumn,
  DataModelSource,
  DataRelation,
  DataTable,
  RelationEnd,
} from "@shared/er-model";
import type { DiagramError } from "./model";

// The model's shape and how a reference finds its table are shared with
// the server (shared/er-model.ts), which writes models as SQL too.
export type {
  Cardinality,
  DataColumn,
  DataModelSource,
  DataRef,
  DataRelation,
  DataTable,
  RelationEnd,
} from "@shared/er-model";
export { findTable } from "@shared/er-model";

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
