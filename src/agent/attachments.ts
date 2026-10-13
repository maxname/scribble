import { type AgentAttachment, MAX_AGENT_ATTACHMENT } from "@shared/schemas";
import { parseDrawio } from "@/diagram/drawio";
import type { Diagram } from "@/diagram/model";

// Files attached to a question go to the agent as text: configuration and
// code as they are (docker-compose, Terraform, Kubernetes, Mermaid,
// PlantUML…), draw.io diagrams as a short list of their blocks, containers
// and connections (the XML would be mostly styles and coordinates).

// Bigger files are not read at all.
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const ATTACH_ACCEPT = [
  ".yml",
  ".yaml",
  ".tf",
  ".tfvars",
  ".hcl",
  ".json",
  ".toml",
  ".ini",
  ".conf",
  ".properties",
  ".xml",
  ".drawio",
  ".mmd",
  ".mermaid",
  ".puml",
  ".plantuml",
  ".md",
  ".txt",
  ".csv",
  ".sql",
  ".sh",
  ".dockerfile",
  "Dockerfile",
].join(",");

const LABEL = 80;
const cut = (value: string, max = LABEL) => {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

// Text with NUL bytes near the start is a binary file.
export function looksBinary(bytes: Uint8Array): boolean {
  return bytes.subarray(0, 8192).includes(0);
}

export function isDrawio(name: string, text: string): boolean {
  return (
    /\.drawio$/i.test(name) ||
    (/\.xml$/i.test(name) && /<mxfile|<mxGraphModel/.test(text.slice(0, 2000)))
  );
}

function describeDiagram(name: string, diagram: Diagram): string[] {
  const labels = new Map(diagram.nodes.map((node) => [node.id, node.label.trim()]));
  const boxes = new Map(diagram.boxes.map((box) => [box.id, box.label.trim()]));
  const out = [
    `Страница «${name}»: блоков ${diagram.nodes.length}, связей ${diagram.edges.length}.`,
  ];
  // Unnamed boxes and blocks are only counted: they are mostly decoration.
  const named = diagram.boxes.filter((box) => box.label.trim());
  if (named.length > 0) {
    out.push("Контейнеры:");
    for (const box of named) {
      const parent = box.parent ? boxes.get(box.parent) : undefined;
      out.push(`- «${cut(box.label.trim())}»${parent ? ` в «${cut(parent)}»` : ""}`);
    }
  }
  const blocks = diagram.nodes.filter((node) => node.label.trim());
  if (blocks.length > 0) out.push("Блоки:");
  for (const node of blocks) {
    const box = node.box ? boxes.get(node.box) : undefined;
    const shape = node.shape === "rect" ? "" : ` (${node.shape})`;
    out.push(`- «${cut(node.label.trim())}»${shape}${box ? ` в «${cut(box)}»` : ""}`);
  }
  const unnamed = diagram.nodes.length - blocks.length;
  if (unnamed > 0) out.push(`Блоков без подписи: ${unnamed}.`);
  const end = (id: string) => labels.get(id) || boxes.get(id) || "";
  const edges = diagram.edges.filter((edge) => end(edge.from) || end(edge.to));
  if (edges.length > 0) {
    out.push("Связи:");
    for (const edge of edges) {
      const label = edge.label?.trim();
      const a = cut(end(edge.from) || "без подписи", 48);
      const b = cut(end(edge.to) || "без подписи", 48);
      out.push(
        `- «${a}» → «${b}»${label ? ` подпись «${cut(label)}»` : ""}${edge.dashed ? " пунктир" : ""}`,
      );
    }
  }
  const loose = diagram.edges.length - edges.length;
  if (loose > 0) out.push(`Связей между блоками без подписи: ${loose}.`);
  return out;
}

// A draw.io file as text for the agent (null: not readable as draw.io).
export function drawioText(source: string): string | null {
  const file = parseDrawio(source);
  if ("error" in file) return null;
  return [
    "Схема draw.io (разобрана на блоки и связи).",
    ...file.pages.flatMap((page) => ["", ...describeDiagram(page.name, page.diagram)]),
  ].join("\n");
}

export type AttachResult = { ok: true; file: AgentAttachment } | { ok: false; error: string };

// Reads a picked or dropped file (Russian errors for the user).
export async function readAttachment(file: File): Promise<AttachResult> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return { ok: false, error: `«${file.name}» больше 5 МБ` };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (looksBinary(bytes)) {
    return { ok: false, error: `«${file.name}» — не текстовый файл` };
  }
  const raw = new TextDecoder().decode(bytes);
  const text = isDrawio(file.name, raw) ? (drawioText(raw) ?? raw) : raw;
  if (text.length > MAX_AGENT_ATTACHMENT) {
    return {
      ok: false,
      error: `«${file.name}» длиннее ${MAX_AGENT_ATTACHMENT.toLocaleString("ru")} знаков`,
    };
  }
  if (!text.trim()) return { ok: false, error: `«${file.name}» пустой` };
  return { ok: true, file: { name: file.name, text } };
}
