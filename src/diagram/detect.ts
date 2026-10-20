// Which diagram code a piece of text is (pure): pasted text, a dropped file.
import { looksLikeDdl } from "./ddl";
import { parseDrawio } from "./drawio";
import { looksLikeMermaidEr } from "./er-mermaid";
import { parseMermaid } from "./mermaid";
import { blankFrontMatter, looksLikeMermaidMindmap } from "./mindmap-mermaid";
import type { Diagram } from "./model";
import { parsePlantUml } from "./plantuml";

// Block diagrams: drawn as blocks and lines (the paste bar, the import dialog).
export type DiagramFormat = "mermaid" | "plantuml" | "drawio";

// What pasted text may be: a block diagram, or the text of a diagram object
// — a Mermaid sequenceDiagram or mindmap — or of a data model — a Mermaid
// erDiagram or SQL DDL (CREATE TABLE …).
export type PasteFormat = DiagramFormat | "sequence" | "mindmap" | "er" | "ddl";

export const FORMAT_NAMES: Record<DiagramFormat, string> = {
  mermaid: "Mermaid",
  plantuml: "PlantUML",
  drawio: "draw.io",
};

export function detectFormat(text: string): PasteFormat | null {
  const head = blankFrontMatter(text)
    .replace(/^\s*(%%.*\n\s*)*/, "")
    .trimStart();
  if (/^(flowchart|graph)\b/i.test(head)) return "mermaid";
  if (/^sequenceDiagram\b/.test(head)) return "sequence";
  if (looksLikeMermaidMindmap(text)) return "mindmap";
  if (looksLikeMermaidEr(text)) return "er";
  if (/^@startuml\b/i.test(head)) return "plantuml";
  if (/^(<\?xml[^>]*>\s*)?<(mxfile|mxGraphModel)\b/i.test(head)) return "drawio";
  if (looksLikeDdl(text)) return "ddl";
  return null;
}

// Block diagram code (the paste bar offers to draw it), not an object's text.
export function isBlockFormat(format: PasteFormat): format is DiagramFormat {
  return format === "mermaid" || format === "plantuml" || format === "drawio";
}

export function formatOfFile(name: string): DiagramFormat | null {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "mmd" || ext === "mermaid") return "mermaid";
  if (ext === "puml" || ext === "plantuml" || ext === "pu" || ext === "iuml") return "plantuml";
  if (ext === "drawio" || ext === "xml") return "drawio";
  return null;
}

// The diagram in a text of a known format (draw.io: its first page).
export function parseDiagram(format: DiagramFormat, text: string): Diagram | null {
  if (format === "mermaid") return parseMermaid(text);
  if (format === "plantuml") return parsePlantUml(text);
  const file = parseDrawio(text);
  return "error" in file ? null : (file.pages[0]?.diagram ?? null);
}
