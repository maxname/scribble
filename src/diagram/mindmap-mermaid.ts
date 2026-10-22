// Mermaid's `mindmap` read into a mind map (pure): «mindmap», then the theme
// and its branches, a node's parent being the nearest line above it indented
// less. A node is its words, or an id and its words in a shape — ((circle)),
// (rounded), [square], {{hexagon}}, ))bang((, )cloud( — which the map does
// not keep; «::icon(…)» lines and «:::class» marks are read past. Errors are
// line-numbered, in Russian, as the other parsers' (model.ts).
import {
  MAX_MIND_NODES,
  type MindmapSettings,
  type MindNode,
  parseMindmap,
} from "../canvas/mindmap";
import type { DiagramError } from "./model";

export interface MindmapParse {
  // Null when nothing usable was read (see `errors`).
  settings: MindmapSettings | null;
  errors: DiagramError[];
}

// Openers and closers, longest first.
const SHAPES: readonly [string, string][] = [
  ["((", "))"],
  ["{{", "}}"],
  ["))", "(("],
  ["(", ")"],
  ["[", "]"],
  [")", "("],
];

// Front matter («---» … «---» at the very top) as blank lines, so the lines
// keep their numbers.
export function blankFrontMatter(text: string): string {
  const lines = text.replace(/^﻿/, "").split("\n");
  if (lines[0]?.trim() !== "---") return lines.join("\n");
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
  if (end < 0) return lines.join("\n");
  return lines.map((line, index) => (index <= end ? "" : line)).join("\n");
}

// The words of a node: quotes and markdown strings («"`**text**`"») taken
// off, line breaks as spaces.
function cleanWords(words: string): string {
  let text = words.trim();
  const quoted = /^"([\s\S]*)"$/.exec(text);
  if (quoted) text = (quoted[1] ?? "").trim();
  const markdown = /^`([\s\S]*)`$/.exec(text);
  if (markdown) text = (markdown[1] ?? "").replace(/\*\*|__/g, "").trim();
  return text
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type NodeLine = { text: string } | { error: string; hint: string };

// A node line (trimmed, without its «:::class»).
function readNode(line: string): NodeLine {
  const at = line.search(/[([{)]/);
  // Words with brackets in them (a space before the bracket) are just words.
  if (at < 0 || /\s/.test(line.slice(0, at))) return { text: cleanWords(line) };
  const id = line.slice(0, at);
  for (const [open, close] of SHAPES) {
    if (!line.startsWith(open, at)) continue;
    const inner = line.slice(at + open.length);
    if (!inner.endsWith(close) || inner.length < close.length) {
      return {
        error: `не закрыта форма «${open}»`,
        hint: `Закройте её: «${id || "id"}${open}текст${close}».`,
      };
    }
    const text = cleanWords(inner.slice(0, inner.length - close.length));
    return { text: text || id };
  }
  return { text: cleanWords(line) };
}

export function parseMermaidMindmap(
  source: string,
  newId: () => string = () => crypto.randomUUID(),
): MindmapParse {
  const errors: DiagramError[] = [];
  const error = (line: number, message: string, hint?: string) =>
    errors.push({ line, message: `Строка ${line}: ${message}`, ...(hint && { hint }) });
  const lines = blankFrontMatter(source).split("\n");
  let header = false;
  // The open path: the node at each indentation, the theme first.
  const path: { indent: number; node: MindNode }[] = [];
  let count = 0;
  for (const [index, full] of lines.entries()) {
    const line = index + 1;
    const text = full.trim();
    if (!text || text.startsWith("%%")) continue;
    if (!header) {
      if (!/^mindmap$/.test(text)) {
        error(line, "нужна диаграмма mindmap", "Начните с «mindmap».");
        return { settings: null, errors };
      }
      header = true;
      continue;
    }
    // Decorations of the node above.
    if (text.startsWith("::icon(") || text.startsWith(":::")) continue;
    const read = readNode(text.replace(/\s*:::[^()[\]{}]*$/, ""));
    if ("error" in read) {
      error(line, read.error, read.hint);
      continue;
    }
    if (!read.text) {
      error(line, "у узла нет текста", "Напишите тему узла.");
      continue;
    }
    if (count >= MAX_MIND_NODES) {
      error(line, `в карте больше ${MAX_MIND_NODES} узлов`, "Разбейте её на несколько карт.");
      break;
    }
    const indent = (/^\s*/.exec(full)?.[0] ?? "").replace(/\t/g, "  ").length;
    const node: MindNode = { id: newId(), text: read.text, children: [] };
    const theme = path[0];
    if (theme && indent <= theme.indent) {
      error(line, "у карты одна тема в центре", "Сдвиньте строку правее темы.");
      continue;
    }
    while (path.length > 1 && (path.at(-1)?.indent ?? 0) >= indent) path.pop();
    path.at(-1)?.node.children.push(node);
    path.push({ indent, node });
    count++;
  }
  const root = path[0]?.node;
  if (!header) {
    errors.push({ line: 1, message: "Нужна диаграмма mindmap", hint: "Начните с «mindmap»." });
  } else if (!root && errors.length === 0) {
    error(lines.length, "в карте нет темы", "Напишите тему под «mindmap», с отступом.");
  }
  return {
    settings: root ? parseMindmap({ root: { ...root, layout: "mindmap" } }) : null,
    errors,
  };
}

// Whether a text is a Mermaid mindmap (a cheap check for a paste): its first
// line past front matter and «%%» comments.
export function looksLikeMermaidMindmap(text: string): boolean {
  const head = blankFrontMatter(text)
    .replace(/^(\s*%%[^\n]*(\n|$))*/, "")
    .trimStart();
  return /^mindmap[ \t]*(\r?\n|$)/.test(head);
}
