import {
  AGENT_IMAGE_TYPES,
  type AgentAttachment,
  MAX_AGENT_ATTACHMENT,
  MAX_AGENT_IMAGE,
  MAX_AGENT_IMAGE_SIDE,
} from "@shared/schemas";
import { parseDrawio } from "@/diagram/drawio";
import type { Diagram } from "@/diagram/model";

// Files attached to a question go to the agent as text: configuration and
// code as they are (docker-compose, Terraform, Kubernetes, Mermaid,
// PlantUML…), draw.io diagrams as a short list of their blocks, containers
// and connections (the XML would be mostly styles and coordinates).
// Pictures go as images, scaled down to MAX_IMAGE_SIDE (what the models read
// best; the server refuses bigger ones) and kept small.

// Bigger files are not read at all.
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const ATTACH_ACCEPT = [
  ...AGENT_IMAGE_TYPES,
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

export const MAX_IMAGE_SIDE = MAX_AGENT_IMAGE_SIDE;
// Pictures bigger than this (bytes) are re-encoded.
const IMAGE_TARGET = 1_400_000;
const MAX_IMAGE_FILE = 25 * 1024 * 1024;

// The size a picture is scaled down to (never up).
export function fitImage(width: number, height: number, max = MAX_IMAGE_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

async function readImage(file: File): Promise<AttachResult> {
  if (!(AGENT_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, error: `«${file.name}»: подойдут PNG, JPEG, WebP или GIF` };
  }
  if (file.size > MAX_IMAGE_FILE) return { ok: false, error: `«${file.name}» больше 25 МБ` };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, error: `«${file.name}» не открывается как картинка` };
  }
  const size = fitImage(bitmap.width, bitmap.height);
  let blob: Blob = file;
  if (size.width !== bitmap.width || size.height !== bitmap.height || file.size > IMAGE_TARGET) {
    // Diagrams stay sharp as PNG; photos and big screenshots become JPEG.
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return { ok: false, error: `«${file.name}» не удалось уменьшить` };
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const encode = (type: string, quality?: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    blob = (await encode("image/png")) ?? file;
    for (const quality of [0.88, 0.75, 0.6]) {
      if (blob.size <= IMAGE_TARGET) break;
      blob = (await encode("image/jpeg", quality)) ?? blob;
    }
  }
  bitmap.close();
  const data = await base64(blob);
  if (data.length > MAX_AGENT_IMAGE) {
    return { ok: false, error: `«${file.name}» не удалось сжать достаточно` };
  }
  const mime = (AGENT_IMAGE_TYPES as readonly string[]).includes(blob.type)
    ? (blob.type as (typeof AGENT_IMAGE_TYPES)[number])
    : "image/png";
  return { ok: true, file: { name: file.name, image: { mime, data } } };
}

export type AttachResult = { ok: true; file: AgentAttachment } | { ok: false; error: string };

// Reads a picked or dropped file (Russian errors for the user).
export async function readAttachment(file: File): Promise<AttachResult> {
  if (file.type.startsWith("image/")) return readImage(file);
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
