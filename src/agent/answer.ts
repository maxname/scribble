// The agent's answer as blocks to render: paragraphs and lists with bold,
// code and element references (@[id] → a chip), plus the next steps it
// offers (lines starting with ">>", shown as buttons). Parsed again on every
// streamed piece, so half-written markup simply shows as text.

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "code"; text: string }
  | { kind: "ref"; id: string };

export type Block =
  | { kind: "p"; inlines: Inline[] }
  | { kind: "ol" | "ul"; items: Inline[][]; start?: number };

export interface Answer {
  blocks: Block[];
  suggestions: string[];
}

const MAX_SUGGESTIONS = 3;
const INLINE = /\*\*(.+?)\*\*|`([^`\n]+)`|@\[([^\]\s]{1,100})\]/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    const index = match.index ?? 0;
    if (index > at) out.push({ kind: "text", text: text.slice(at, index) });
    if (match[1] !== undefined) out.push({ kind: "bold", text: match[1] });
    else if (match[2] !== undefined) out.push({ kind: "code", text: match[2] });
    else out.push({ kind: "ref", id: match[3] ?? "" });
    at = index + match[0].length;
  }
  if (at < text.length) out.push({ kind: "text", text: text.slice(at) });
  return out;
}

const ORDERED = /^\s*\d{1,3}[.)]\s+(.*)$/;
const BULLET = /^\s*[-*•]\s+(.*)$/;

export function parseAnswer(text: string): Answer {
  const blocks: Block[] = [];
  const suggestions: string[] = [];
  let paragraph: string[] = [];
  let list: { kind: "ol" | "ul"; items: string[]; start: number } | null = null;
  // A blank line inside a list: the list goes on if the next line is an item.
  let gap = false;

  const flush = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "p", inlines: parseInline(paragraph.join("\n")) });
      paragraph = [];
    }
    if (list) {
      const items = list.items.map((item) => parseInline(item));
      blocks.push(
        list.kind === "ol" && list.start !== 1
          ? { kind: "ol", items, start: list.start }
          : { kind: list.kind, items },
      );
      list = null;
    }
    gap = false;
  };

  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const step = /^\s*>>\s*(.+)$/.exec(line);
    if (step) {
      const label = (step[1] ?? "").trim();
      if (label && suggestions.length < MAX_SUGGESTIONS && !suggestions.includes(label)) {
        suggestions.push(label);
      }
      continue;
    }
    if (!line.trim()) {
      if (list) gap = true;
      else flush();
      continue;
    }
    const ordered = ORDERED.exec(line);
    const bullet = ordered ? null : BULLET.exec(line);
    const item = ordered ?? bullet;
    if (item) {
      const kind = ordered ? "ol" : "ul";
      if (paragraph.length > 0 || (list && list.kind !== kind)) flush();
      gap = false;
      list ??= { kind, items: [], start: ordered ? Number(/\d+/.exec(line)?.[0] ?? 1) : 1 };
      list.items.push(item[1] ?? "");
    } else if (list && !gap && /^\s+/.test(raw)) {
      // An indented line continues the list item above it.
      const last = list.items.length - 1;
      list.items[last] = `${list.items[last]} ${line.trim()}`;
    } else {
      if (list) flush();
      paragraph.push(line);
    }
  }
  flush();
  return { blocks, suggestions };
}
