// Formatted block text (pure): paragraphs (plain or list items) of runs, each
// run with its own marks — bold, italic, underline, strikethrough, code, text
// colour, highlight, link. Stored in a shape's `rich` field next to `text`,
// which keeps the plain words (outline names, search, the clipboard). The
// label's own style (font, size, colour, alignment) is the base the marks
// change. Layout here is measured by the caller (canvas text metrics).
import { MAX_FONT_SIZE, MIN_FONT_SIZE } from "@shared/schemas";
import { isColor } from "./style";

export interface RichMarks {
  b?: true;
  i?: true;
  u?: true;
  s?: true;
  code?: true;
  // Font size (world px); absent: the label's.
  size?: number;
  // "#rrggbb" or "#rrggbbaa".
  color?: string;
  bg?: string;
  // http(s) or mailto address.
  href?: string;
}

export interface RichRun extends RichMarks {
  text: string;
}

// "check": a task with a box, ticked when `done` (stickers' task lists).
export type ListKind = "bullet" | "number" | "check";

// A paragraph; "\n" inside its runs is a line break within it (Shift+Enter).
export interface RichParagraph {
  list?: ListKind;
  // A ticked task (list "check").
  done?: true;
  // Space after it (world px); absent: the label's paragraph spacing.
  after?: number;
  runs: RichRun[];
}

export const MAX_PARAGRAPH_AFTER = 100;

export const MAX_RICH_PARAGRAPHS = 200;
export const MAX_RICH_RUNS = 1000;
export const MAX_RICH_TEXT = 5000;
const MAX_HREF = 2000;

// Code is set in the mono face a little smaller, like inline code in docs.
export const CODE_SCALE = 0.9;

// The font size a piece is set in (`fontSize` the label's own): its own size,
// code a little smaller. A piece's line box is this × the line height, as in
// the editor's HTML (a unitless line height follows each piece's font size).
export function pieceSize(marks: RichMarks, fontSize: number): number {
  return (marks.size ?? fontSize) * (marks.code ? CODE_SCALE : 1);
}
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
  if (typeof raw.size === "number" && Number.isFinite(raw.size)) {
    run.size = Math.round(Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, raw.size)));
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
    if (raw.list === "bullet" || raw.list === "number" || raw.list === "check") {
      paragraph.list = raw.list;
    }
    if (raw.list === "check" && (entry as { done?: unknown }).done === true) paragraph.done = true;
    const after = (entry as { after?: unknown }).after;
    if (typeof after === "number" && Number.isFinite(after)) {
      paragraph.after = Math.round(Math.max(0, Math.min(MAX_PARAGRAPH_AFTER, after)));
    }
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
    a.size === b.size &&
    a.color === b.color &&
    a.bg === b.bg &&
    a.href === b.href
  );
}

// Neighbouring runs with the same marks merged, empty runs dropped (line
// breaks inside runs stay: they break the line within the paragraph).
export function normalizeRich(paragraphs: readonly RichParagraph[]): RichParagraph[] {
  return paragraphs.map((paragraph) => {
    const runs: RichRun[] = [];
    for (const run of paragraph.runs) {
      if (!run.text) continue;
      const last = runs.at(-1);
      if (last && sameMarks(last, run)) {
        last.text += run.text;
      } else {
        runs.push({ ...run });
      }
    }
    return {
      ...(paragraph.list && { list: paragraph.list }),
      ...(paragraph.list === "check" && paragraph.done && { done: true as const }),
      ...(paragraph.after !== undefined && { after: paragraph.after }),
      runs,
    };
  });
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
      p.after !== undefined ||
      p.runs.some((run) => run.text.includes("\n")) ||
      p.runs.some(
        (run) => MARK_KEYS.some((key) => run[key]) || run.size || run.color || run.bg || run.href,
      ),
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
  // Font size (world px, before the code scale) and the top of its own line
  // box (size × spacing) from the top of the line, so pieces of different
  // sizes share the line's baseline.
  fontSize: number;
  y: number;
}

export interface RichLine {
  // Top of the line from the top of the block, its height and its baseline
  // (from its top).
  y: number;
  height: number;
  baseline: number;
  // Content width (indent included); the block aligns lines by it.
  width: number;
  segments: RichSegment[];
  // A list item's first line: the bullet or number, ending at `x` (a task:
  // its box, `check` telling whether it is ticked).
  marker?: {
    text: string;
    x: number;
    width: number;
    check?: "todo" | "done";
    // The paragraph it starts (tasks are ticked by it).
    paragraph?: number;
  };
  // A line of a ticked task (drawn struck through, faded).
  done?: true;
}

// The space after a paragraph (not after the last one).
export interface RichGap {
  paragraph: number;
  // Top from the top of the block, and height.
  y: number;
  height: number;
}

export interface RichLayout {
  lines: RichLine[];
  gaps: RichGap[];
  // The widest line and the total height.
  width: number;
  height: number;
}

interface Token extends RichMarks {
  text: string;
  space: boolean;
  // A line break within the paragraph.
  br?: true;
}

// Words and the spaces between them, keeping each run's marks.
function tokens(runs: readonly RichRun[]): Token[] {
  const result: Token[] = [];
  for (const run of runs) {
    const { text, ...marks } = run;
    // A line break is its own token; other whitespace separates words.
    for (const part of text.split(/(\n|[^\S\n]+)/)) {
      if (part === "\n") result.push({ ...marks, text: part, space: false, br: true });
      else if (part) result.push({ ...marks, text: part, space: /^\s+$/.test(part) });
    }
  }
  return result;
}

export interface FontMetrics {
  ascent: number;
  descent: number;
}

// Lines of formatted text wrapped at `width`; `measure` gives a piece of
// text's width with its marks (code in the mono face, bold wider, its own
// size…), `metrics` its font's ascent and descent (approximated by default).
export function layoutRich(
  paragraphs: readonly RichParagraph[],
  {
    width,
    fontSize,
    spacing,
    paragraphSpacing = 0,
    measure,
    metrics = (marks) => {
      const size = (marks.size ?? fontSize) * (marks.code ? CODE_SCALE : 1);
      return { ascent: size * 0.8, descent: size * 0.2 };
    },
  }: {
    width: number;
    // The label's own size; runs may set theirs.
    fontSize: number;
    // Line height as a multiple of the font size.
    spacing: number;
    // Space after each paragraph (world px) unless it sets its own.
    paragraphSpacing?: number;
    measure(text: string, marks: RichMarks): number;
    metrics?(marks: RichMarks): FontMetrics;
  },
): RichLayout {
  const lines: RichLine[] = [];
  const indent = fontSize * LIST_INDENT;
  // A piece's line box, and where its baseline sits in it (text is drawn
  // centred in it, as canvas text is).
  const box = (marks: RichMarks) => pieceSize(marks, fontSize) * spacing;
  const ownBaseline = (marks: RichMarks) => {
    const { ascent, descent } = metrics(marks);
    return (box(marks) - (ascent + descent)) / 2 + ascent;
  };
  let top = 0;
  let number = 0;
  const gaps: RichGap[] = [];
  for (const [index, paragraph] of paragraphs.entries()) {
    number = paragraph.list === "number" ? number + 1 : 0;
    const start = paragraph.list ? indent : 0;
    const room = Math.max(1, width - start);
    let line: RichSegment[] = [];
    let x = 0;
    const first = lines.length;
    // An empty line keeps the size of the text before it.
    let lastMarks: RichMarks = paragraph.runs[0] ?? {};
    const flush = () => {
      // Spaces at the end of a line take no room (the editor's lines hang
      // them too), also those that joined the words before them.
      for (let last = line.at(-1); last; last = line.at(-1)) {
        const words = last.text.trimEnd();
        if (words === last.text) break;
        if (!words) {
          x -= last.width;
          line.pop();
          continue;
        }
        const spaces = measure(last.text.slice(words.length), last);
        last.text = words;
        last.width -= spaces;
        x -= spaces;
        break;
      }
      // Every line holds the label's own font too, as the editor's lines do
      // (CSS's strut): small pieces or code alone keep a plain line's height
      // and baseline, and a line with code is no taller than without.
      const pieces: RichMarks[] = [...(line.length > 0 ? line : [{ size: lastMarks.size }]), {}];
      const baseline = Math.max(...pieces.map(ownBaseline));
      let height = 0;
      for (const piece of pieces) {
        height = Math.max(height, baseline - ownBaseline(piece) + box(piece));
      }
      for (const segment of line) segment.y = baseline - ownBaseline(segment);
      lines.push({
        y: top,
        height,
        baseline,
        width: start + Math.max(0, x),
        segments: line.map((segment) => ({ ...segment, x: segment.x + start })),
      });
      top += height;
      line = [];
      x = 0;
    };
    const place = (token: Token, text: string, w: number) => {
      const { space: _space, text: _text, ...marks } = token;
      lastMarks = marks;
      const last = line.at(-1);
      if (last && sameMarks(last, marks)) {
        last.text += text;
        last.width += w;
      } else {
        line.push({ ...marks, text, x, width: w, fontSize: marks.size ?? fontSize, y: 0 });
      }
      x += w;
    };
    for (const token of tokens(paragraph.runs)) {
      if (token.br) {
        const { br: _br, space: _space, text: _text, ...marks } = token;
        lastMarks = marks;
        flush();
        continue;
      }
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
    if (paragraph.list === "check") {
      // The box: about a cap height square, in the indent.
      const box = fontSize * 0.95;
      const target = lines[first] as RichLine;
      target.marker = {
        text: "",
        x: start - fontSize * 0.45,
        width: box,
        check: paragraph.done ? "done" : "todo",
        paragraph: index,
      };
      if (paragraph.done) for (const line of lines.slice(first)) line.done = true;
    } else if (paragraph.list) {
      const text = paragraph.list === "bullet" ? "•" : `${number}.`;
      const w = measure(text, {});
      const target = lines[first] as RichLine;
      target.marker = { text, x: start - fontSize * 0.4, width: w };
    }
    if (index < paragraphs.length - 1) {
      const gap = paragraph.after ?? paragraphSpacing;
      gaps.push({ paragraph: index, y: top, height: gap });
      top += gap;
    }
  }
  return {
    lines,
    gaps,
    width: Math.max(0, ...lines.map((line) => line.width)),
    height: top,
  };
}
