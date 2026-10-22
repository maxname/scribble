// Text pasted on the canvas (pure, the spec's «Вставка»: Ctrl V of Mermaid or
// DDL makes the diagram it describes): what it becomes.
// - Block diagram code (Mermaid flowchart, PlantUML, draw.io): the paste bar
//   offers to draw it in blocks.
// - A Mermaid sequenceDiagram: a sequence object; participants named like
//   blocks of the page stand for them.
// - A Mermaid mindmap: a mind map object.
// - A Mermaid erDiagram or SQL DDL: one data-model object with internal
//   tables and columns, laid out by their foreign-key relations (what the
//   limits leave out is told: `notice`).
// - Anything else, or diagram code that does not read: the text itself (the
//   first error's line is told).

import { linkParticipants } from "../canvas/convert";
import type { StyledNode } from "../canvas/doc";
import { type ErSettings, erFromModel, erTruncation } from "../canvas/er-diagram";
import type { MindmapSettings } from "../canvas/mindmap";
import { parseSequence, type SequenceSettings } from "../canvas/sequence";
import { parseMermaidSequence } from "../canvas/sequence-text";
import { parseDdl } from "./ddl";
import { type DiagramFormat, detectFormat, isBlockFormat } from "./detect";
import { parseMermaidEr } from "./er-mermaid";
import { blankFrontMatter, parseMermaidMindmap } from "./mindmap-mermaid";

export type Pasted =
  | { kind: "blocks"; format: DiagramFormat }
  | { kind: "sequence"; sequence: SequenceSettings }
  | { kind: "mindmap"; mindmap: MindmapSettings }
  | { kind: "datamodel"; er: ErSettings; notice: string | null }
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
  return { kind: "datamodel", er: erFromModel(model, newId), notice: erTruncation(model) };
}
