// Text pasted on the canvas (pure, the spec's «Вставка»: Ctrl V of Mermaid or
// DDL makes the diagram it describes): what it becomes.
// - Block diagram code (Mermaid flowchart, PlantUML, draw.io): the paste bar
//   offers to draw it in blocks.
// - A Mermaid sequenceDiagram: a sequence object; participants named like
//   blocks of the page stand for them.
// - A Mermaid mindmap: a mind map object.
// - A Mermaid erDiagram or SQL DDL: tables (a `table` node each, until the
//   data model is one object), their foreign keys pointing at the tables'
//   nodes and columns, laid out by their relations.
// - Anything else, or diagram code that does not read: the text itself (the
//   first error's line is told).
import { linkParticipants } from "../canvas/convert";
import type { StyledNode } from "../canvas/doc";
import {
  layoutTables,
  MAX_COLUMNS,
  parseTable,
  TABLE_WIDTH,
  type TableColumn,
  type TableSettings,
  tableHeight,
} from "../canvas/er";
import { snapPoint } from "../canvas/geometry";
import type { MindmapSettings } from "../canvas/mindmap";
import { parseSequence, type SequenceSettings } from "../canvas/sequence";
import { parseMermaidSequence } from "../canvas/sequence-text";
import { type DataModelSource, findColumn, findTable } from "./data-model";
import { parseDdl } from "./ddl";
import { type DiagramFormat, detectFormat, isBlockFormat } from "./detect";
import { parseMermaidEr } from "./er-mermaid";
import { blankFrontMatter, parseMermaidMindmap } from "./mindmap-mermaid";

// A table placed by its relations, from the top-left (0, 0) of them all.
export interface PastedTable {
  id: string;
  table: TableSettings;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Pasted =
  | { kind: "blocks"; format: DiagramFormat }
  | { kind: "sequence"; sequence: SequenceSettings }
  | { kind: "mindmap"; mindmap: MindmapSettings }
  | { kind: "tables"; tables: PastedTable[]; width: number; height: number }
  // `failed`: the line of the first error when the text is diagram code that
  // does not read; null for plain text.
  | { kind: "text"; failed: number | null };

const failed = (errors: readonly { line: number }[]): Pasted => ({
  kind: "text",
  failed: errors.length > 0 ? Math.min(...errors.map((error) => error.line)) : 1,
});

export function readPaste(
  text: string,
  nodes: readonly StyledNode[],
  newId: () => string = () => crypto.randomUUID(),
): Pasted {
  const format = detectFormat(text);
  if (!format) return { kind: "text", failed: null };
  if (isBlockFormat(format)) return { kind: "blocks", format };
  if (format === "sequence") {
    const parsed = parseMermaidSequence(blankFrontMatter(text), parseSequence(null), newId);
    if (parsed.errors.length > 0) return failed(parsed.errors);
    return { kind: "sequence", sequence: linkParticipants(parsed.settings, nodes) };
  }
  if (format === "mindmap") {
    const { settings, errors } = parseMermaidMindmap(text, newId);
    if (errors.length > 0 || !settings) return failed(errors);
    return { kind: "mindmap", mindmap: settings };
  }
  const { model, errors } = format === "er" ? parseMermaidEr(text) : parseDdl(text);
  if (errors.length > 0 || model.tables.length === 0) return failed(errors);
  return { kind: "tables", ...placeTables(modelTables(model, newId)) };
}

// The model's tables as `table` node settings, each with a node id: columns
// get ids, a foreign key points at its table's node and column (a key to a
// table or column the model lacks is left a plain column).
export function modelTables(
  model: DataModelSource,
  newId: () => string = () => crypto.randomUUID(),
): { id: string; table: TableSettings }[] {
  const ids = model.tables.map(() => newId());
  const columnIds = model.tables.map((table) =>
    table.columns.slice(0, MAX_COLUMNS).map(() => newId()),
  );
  return model.tables.map((table, index) => {
    const columns: TableColumn[] = table.columns.slice(0, MAX_COLUMNS).map((column, at) => {
      const target = column.fk && findTable(model.tables, column.fk, table.schema);
      const targetIndex = target ? model.tables.indexOf(target) : -1;
      const targetColumn = target && column.fk ? findColumn(target, column.fk.column) : undefined;
      const columnIndex = target && targetColumn ? target.columns.indexOf(targetColumn) : -1;
      const fkTable = ids[targetIndex];
      const fkColumn = columnIds[targetIndex]?.[columnIndex];
      return {
        id: columnIds[index]?.[at] as string,
        name: column.name,
        type: column.type,
        ...(column.pk && { pk: true as const }),
        ...(fkTable && fkColumn && { fk: { table: fkTable, column: fkColumn } }),
      };
    });
    return {
      id: ids[index] as string,
      table: parseTable({
        name: table.name,
        ...(table.schema && { schema: table.schema }),
        columns,
      }),
    };
  });
}

// Tables laid out by their relations (er.ts `layoutTables`: what refers to
// others on the left), from (0, 0), on the grid; the box they take.
export function placeTables(tables: readonly { id: string; table: TableSettings }[]): {
  tables: PastedTable[];
  width: number;
  height: number;
} {
  const sized = tables.map(({ id, table }) => ({
    id,
    table,
    width: TABLE_WIDTH,
    height: tableHeight(table),
    refs: table.columns.flatMap((column) => (column.fk ? [column.fk.table] : [])),
  }));
  const at = layoutTables(sized);
  const placed = sized.map(({ id, table, width, height }) => ({
    id,
    table,
    ...snapPoint(at.get(id) ?? { x: 0, y: 0 }),
    width,
    height,
  }));
  return {
    tables: placed,
    width: Math.max(0, ...placed.map((table) => table.x + table.width)),
    height: Math.max(0, ...placed.map((table) => table.y + table.height)),
  };
}
