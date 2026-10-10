// Which diagram code a piece of text is (pure): pasted text, a dropped file.
import { parseDrawio } from "./drawio";
import { parseMermaid } from "./mermaid";
import type { Diagram } from "./model";
import { parsePlantUml } from "./plantuml";

export type DiagramFormat = "mermaid" | "plantuml" | "drawio";

export const FORMAT_NAMES: Record<DiagramFormat, string> = {
  mermaid: "Mermaid",
  plantuml: "PlantUML",
  drawio: "draw.io",
};

export function detectFormat(text: string): DiagramFormat | null {
  const head = text.replace(/^\s*(%%.*\n\s*)*/, "").trimStart();
  if (/^(flowchart|graph)\b/i.test(head)) return "mermaid";
  if (/^@startuml\b/i.test(head)) return "plantuml";
  if (/^(<\?xml[^>]*>\s*)?<(mxfile|mxGraphModel)\b/i.test(head)) return "drawio";
  return null;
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
