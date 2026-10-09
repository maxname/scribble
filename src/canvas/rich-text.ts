// Formatted block text (pure): paragraphs (plain or list items) of runs, each
// run with its own marks — bold, italic, underline, strikethrough, code, text
// colour, highlight, link. Stored in a shape's `rich` field next to `text`,
// which keeps the plain words (outline names, search, the clipboard). The
// label's own style (font, size, colour, alignment) is the base the marks
// change. Layout here is measured by the caller (canvas text metrics).
import { isColor } from "./style";

export interface RichMarks {
  b?: true;
  i?: true;
  u?: true;
  s?: true;
  code?: true;
  // "#rrggbb" or "#rrggbbaa".
  color?: string;
  bg?: string;
  // http(s) or mailto address.
  href?: string;
}

export interface RichRun extends RichMarks {
  text: string;
}

export type ListKind = "bullet" | "number";

export interface RichParagraph {
  list?: ListKind;
  runs: RichRun[];
}

export const MAX_RICH_PARAGRAPHS = 200;
export const MAX_RICH_RUNS = 1000;
export const MAX_RICH_TEXT = 5000;
const MAX_HREF = 2000;

// Code is set in the mono face a little smaller, like inline code in docs.
export const CODE_SCALE = 0.9;
// List items start this far in (× font size); markers sit in the gap.
export const LIST_INDENT = 1.4;

const MARK_KEYS = ["b", "i", "u", "s", "code"] as const;

// A link address the canvas may open: http(s) or mailto, nothing else.
export function safeHref(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_HREF) {
    return null;
  }
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

// What the link button makes of what was typed: "example.com" → https.
export function hrefFromInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return safeHref(trimmed) ?? safeHref(`https://${trimmed}`);
}

function parseColor(value: unknown): string | undefined {
  return typeof value === "string" && value.startsWith("#") && isColor(value)
    ? value.toLowerCase()
    : undefined;
}

function parseRun(value: unknown): RichRun | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.text !== "string" || raw.text.length === 0) return null;
  const run: RichRun = { text: raw.text };
  for (const key of MARK_KEYS) {
    if (raw[key] === true) run[key] = true;
  }
  const color = parseColor(raw.color);
  const bg = parseColor(raw.bg);
  const href = safeHref(raw.href);
  if (color) run.color = color;
  if (bg) run.bg = bg;
  if (href) run.href = href;
  return run;
}

// Formatted text from untrusted data (a remote document, a clipboard
// payload); null when there is none or it is not formatted text.
export function parseRich(value: unknown): RichParagraph[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const paragraphs: RichParagraph[] = [];
  let runs = 0;
  let length = 0;
  for (const entry of value.slice(0, MAX_RICH_PARAGRAPHS)) {
    if (typeof entry !== "object" || entry === null) continue;
    const raw = entry as { list?: unknown; runs?: unknown };
    const paragraph: RichParagraph = { runs: [] };
    if (raw.list === "bullet" || raw.list === "number") paragraph.list = raw.list;
    for (const item of Array.isArray(raw.runs) ? raw.runs : []) {
      const run = parseRun(item);
      if (!run || runs >= MAX_RICH_RUNS || length >= MAX_RICH_TEXT) continue;
      run.text = run.text.slice(0, MAX_RICH_TEXT - length);
      length += run.text.length;
      runs++;
      paragraph.runs.push(run);
    }
    paragraphs.push(paragraph);
  }
  return paragraphs.length > 0 ? normalizeRich(paragraphs) : null;
}

export function sameMarks(a: RichMarks, b: RichMarks): boolean {
  return (
    MARK_KEYS.every((key) => a[key] === b[key]) &&
    a.color === b.color &&
    a.bg === b.bg &&
    a.href === b.href
  );
}

// Neighbouring runs with the same marks merged, empty runs dropped, line
// breaks inside runs turned into paragraphs.
export function normalizeRich(paragraphs: readonly RichParagraph[]): RichParagraph[] {
  const result: RichParagraph[] = [];
  for (const paragraph of paragraphs) {
    let current: RichParagraph = { ...(paragraph.list && { list: paragraph.list }), runs: [] };
    result.push(current);
    for (const run of paragraph.runs) {
      const pieces = run.text.split("\n");
      pieces.forEach((piece, index) => {
        if (index > 0) {
          current = { ...(paragraph.list && { list: paragraph.list }), runs: [] };
          result.push(current);
        }
        if (!piece) return;
        const last = current.runs.at(-1);
        if (last && sameMarks(last, run)) {
          last.text += piece;
        } else {
          current.runs.push({ ...run, text: piece });
        }
      });
    }
  }
  return result;
}

// The plain words: paragraphs on their own lines.
export function richPlain(paragraphs: readonly RichParagraph[]): string {
  return paragraphs.map((p) => p.runs.map((run) => run.text).join("")).join("\n");
}

// Whether any formatting is used (else the label is stored as plain text).
export function hasFormatting(paragraphs: readonly RichParagraph[]): boolean {
  return paragraphs.some(
    (p) =>
      p.list !== undefined ||
      p.runs.some((run) => MARK_KEYS.some((key) => run[key]) || run.color || run.bg || run.href),
  );
}

// Plain text as paragraphs (editing a plain label).
export function richFromPlain(text: string): RichParagraph[] {
  return text.split("\n").map((line) => ({ runs: line ? [{ text: line }] : [] }));
}

// --- layout ---

export interface RichSegment extends RichMarks {
  text: string;
  // Left edge within the line and width (world px).
  x: number;
  width: number;
}

export interface RichLine {
  // Top of the line from the top of the block.
  y: number;
  // Content width (indent included); the block aligns lines by it.
  width: number;
  segments: RichSegment[];
  // A list item's first line: the bullet or number, ending at `x`.
  marker?: { text: string; x: number; width: number };
}

export interface RichLayout {
  lines: RichLine[];
  // The widest line and the total height.
  width: number;
  height: number;
}

interface Token extends RichMarks {
  text: string;
  space: boolean;
}

// Words and the spaces between them, keeping each run's marks.
function tokens(runs: readonly RichRun[]): Token[] {
  const result: Token[] = [];
  for (const run of runs) {
    const { text, ...marks } = run;
    for (const part of text.split(/(\s+)/)) {
      if (part) result.push({ ...marks, text: part, space: /^\s+$/.test(part) });
    }
  }
  return result;
}

// Lines of formatted text wrapped at `width`; `measure` gives a piece of
// text's width with its marks (code in the mono face, bold wider…).
export function layoutRich(
  paragraphs: readonly RichParagraph[],
  {
    width,
    fontSize,
    lineHeight,
    measure,
  }: {
    width: number;
    fontSize: number;
    lineHeight: number;
    measure(text: string, marks: RichMarks): number;
  },
): RichLayout {
  const lines: RichLine[] = [];
  const indent = fontSize * LIST_INDENT;
  let number = 0;
  for (const paragraph of paragraphs) {
    number = paragraph.list === "number" ? number + 1 : 0;
    const start = paragraph.list ? indent : 0;
    const room = Math.max(1, width - start);
    let line: RichSegment[] = [];
    let x = 0;
    const first = lines.length;
    const flush = () => {
      // Spaces at the end of a line take no room.
      while (line.length > 0 && !(line.at(-1) as RichSegment).text.trim()) {
        x -= (line.pop() as RichSegment).width;
      }
      lines.push({
        y: lines.length * lineHeight,
        width: start + Math.max(0, x),
        segments: line.map((segment) => ({ ...segment, x: segment.x + start })),
      });
      line = [];
      x = 0;
    };
    const place = (token: Token, text: string, w: number) => {
      const { space: _space, text: _text, ...marks } = token;
      const last = line.at(-1);
      if (last && sameMarks(last, marks)) {
        last.text += text;
        last.width += w;
      } else {
        line.push({ ...marks, text, x, width: w });
      }
      x += w;
    };
    for (const token of tokens(paragraph.runs)) {
      const w = measure(token.text, token);
      if (token.space) {
        if (line.length > 0) place(token, token.text, w);
        continue;
      }
      if (x + w > room && line.length > 0) flush();
      if (w <= room) {
        place(token, token.text, w);
        continue;
      }
      // A word longer than the line: broken anywhere.
      let piece = "";
      for (const char of token.text) {
        if (x + measure(piece + char, token) > room && (piece || line.length > 0)) {
          if (piece) place(token, piece, measure(piece, token));
          flush();
          piece = "";
        }
        piece += char;
      }
      if (piece) place(token, piece, measure(piece, token));
    }
    flush();
    if (paragraph.list) {
      const text = paragraph.list === "bullet" ? "•" : `${number}.`;
      const w = measure(text, {});
      const target = lines[first] as RichLine;
      target.marker = { text, x: start - fontSize * 0.4, width: w };
    }
  }
  return {
    lines,
    width: Math.max(0, ...lines.map((line) => line.width)),
    height: lines.length * lineHeight,
  };
}
