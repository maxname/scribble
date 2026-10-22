// Formatted text in the browser's editable HTML and back (the block text
// editor is a contenteditable element formatted with the browser's own
// commands). Whatever HTML ends up there (typed, pasted, made by commands) is
// read back into rich-text.ts paragraphs, keeping only what they can say.
import {
  type ListKind,
  normalizeRich,
  type RichMarks,
  type RichParagraph,
  type RichRun,
  safeHref,
} from "./rich-text";

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Sizes in the editable are in world px times `--u` (screen px per world
// px, set by the editor with the zoom), so nesting does not compound them.
export function sizeCss(size: number): string {
  return `calc(var(--u) * ${size})`;
}

function sizeFromCss(value: string): number | null {
  const match =
    value.match(/var\(--u\)\s*\*\s*([\d.]+)/) ?? value.match(/([\d.]+)\s*\*\s*var\(--u\)/);
  return match ? Math.round(Number(match[1])) : null;
}

function runHtml(run: RichRun): string {
  let html = escapeHtml(run.text).replace(/\n/g, "<br>");
  if (run.code) html = `<code>${html}</code>`;
  if (run.b) html = `<b>${html}</b>`;
  if (run.i) html = `<i>${html}</i>`;
  if (run.u) html = `<u>${html}</u>`;
  if (run.s) html = `<s>${html}</s>`;
  const css = [
    run.size && `font-size: ${sizeCss(run.size)}`,
    run.color && `color: ${run.color}`,
    run.bg && `background-color: ${run.bg}`,
  ].filter(Boolean);
  if (css.length > 0) html = `<span style="${css.join("; ")}">${html}</span>`;
  if (run.href) html = `<a href="${escapeHtml(run.href)}">${html}</a>`;
  return html;
}

// The editable HTML for paragraphs: a <div> per line, list items in <ul>/<ol>.
export function richToHtml(paragraphs: readonly RichParagraph[]): string {
  let html = "";
  let open: ListKind | null = null;
  const close = () => {
    if (open) html += open === "number" ? "</ol>" : "</ul>";
    open = null;
  };
  for (const [index, paragraph] of paragraphs.entries()) {
    let content = paragraph.runs.map(runHtml).join("") || "<br>";
    // A line break at the very end needs a second one to show.
    if (paragraph.runs.at(-1)?.text.endsWith("\n")) content += "<br>";
    // Its own space after it (none after the last paragraph).
    const style =
      paragraph.after !== undefined && index < paragraphs.length - 1
        ? ` style="margin-bottom: ${sizeCss(paragraph.after)}"`
        : "";
    if (paragraph.list) {
      if (open !== paragraph.list) {
        close();
        html +=
          paragraph.list === "bullet"
            ? "<ul>"
            : paragraph.list === "check"
              ? "<ul data-check>"
              : "<ol>";
        open = paragraph.list;
      }
      html += `<li${paragraph.done ? " data-done" : ""}${style}>${content}</li>`;
    } else {
      close();
      html += `<div${style}>${content}</div>`;
    }
  }
  close();
  return html;
}

// "rgb(29, 78, 216)" / "#1D4ED8" → "#1d4ed8", a translucent colour with its
// alpha ("rgba(29, 78, 216, 0.5)" → "#1d4ed880"), a clear one too: alpha 0
// is a colour picked on purpose (words hidden, "#1d4ed800"), not none. Null
// for no colour ("transparent", "", what cannot be read).
export function cssColorToHex(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) {
    return `#${[...v.slice(1)].map((c) => c + c).join("")}`;
  }
  const match = v.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?\s*\)$/);
  if (!match) return null;
  const [r, g, b] = [match[1], match[2], match[3]].map((n) => Math.min(255, Number(n)));
  const alphaText = match[4];
  const alpha = alphaText
    ? alphaText.endsWith("%")
      ? Number(alphaText.slice(0, -1)) / 100
      : Number(alphaText)
    : 1;
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
  return `#${hex(r as number)}${hex(g as number)}${hex(b as number)}${alpha < 1 ? hex(Math.max(0, alpha) * 255) : ""}`;
}

// A highlight (background) as the browser has it: where there is none it
// says "transparent" or rgba(0, 0, 0, 0) (queryCommandValue, computed
// styles; «Нет» takes the background off), so those are no highlight; a
// clear colour of its own ("rgba(250, 204, 21, 0)") is kept as one.
export function highlightToHex(value: string | null | undefined): string | null {
  const hex = cssColorToHex(value);
  return hex === "#00000000" ? null : hex;
}

// Whether two #rrggbb[aa] colours are the same: the browser writes a
// translucent colour's alpha as a rounded fraction ("0.25"), so a step of
// alpha either way is the same colour.
export function sameColor(a: string, b: string): boolean {
  const alpha = (hex: string) => (hex.length === 9 ? Number.parseInt(hex.slice(7), 16) : 255);
  return (
    a.slice(0, 7).toLowerCase() === b.slice(0, 7).toLowerCase() &&
    Math.abs(alpha(a) - alpha(b)) <= 1
  );
}

const BLOCKS = new Set([
  "div",
  "p",
  "li",
  "ul",
  "ol",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "pre",
]);

// The marks an element adds to the text inside it.
function elementMarks(
  el: HTMLElement,
  marks: RichMarks,
  base: string,
  baseSize: number,
): RichMarks {
  const next: RichMarks = { ...marks };
  const tag = el.tagName.toLowerCase();
  if (tag === "b" || tag === "strong") next.b = true;
  if (tag === "i" || tag === "em") next.i = true;
  if (tag === "u" || tag === "ins") next.u = true;
  if (tag === "s" || tag === "strike" || tag === "del") next.s = true;
  if (tag === "code" || tag === "kbd" || tag === "samp" || tag === "tt") next.code = true;
  if (tag === "a") {
    const href = safeHref(el.getAttribute("href"));
    if (href) next.href = href;
  }
  if (tag === "font") {
    const color = cssColorToHex(el.getAttribute("color"));
    if (color) next.color = color;
  }
  const style = el.style;
  const weight = style.fontWeight;
  if (weight === "bold" || weight === "bolder" || Number(weight) >= 600) next.b = true;
  if (weight === "normal" || (Number(weight) > 0 && Number(weight) < 600)) delete next.b;
  if (style.fontStyle === "italic") next.i = true;
  const decoration = `${style.textDecorationLine} ${style.textDecoration}`;
  if (decoration.includes("underline")) next.u = true;
  if (decoration.includes("line-through")) next.s = true;
  // A clear colour (alpha 0) is a mark too: those words stay hidden.
  const color = cssColorToHex(style.color);
  if (color) next.color = color;
  const bg = highlightToHex(style.backgroundColor);
  if (bg) next.bg = bg;
  const size = sizeFromCss(style.fontSize);
  if (size !== null) {
    if (size === baseSize) delete next.size;
    else next.size = size;
  }
  // The label's own colour is no mark (the «Обычный» swatch sets it, the
  // browser copies it onto pieces it rewraps), translucent or not.
  if (next.color && sameColor(next.color, base)) delete next.color;
  return next;
}

// Whether nothing follows `el` in its line (up to the enclosing block).
function endsLine(el: Node, root: HTMLElement): boolean {
  for (let at: Node | null = el; at && at !== root; at = at.parentNode) {
    if (
      at !== el &&
      at.nodeType === Node.ELEMENT_NODE &&
      BLOCKS.has((at as HTMLElement).tagName.toLowerCase())
    ) {
      return true;
    }
    for (let next = at.nextSibling; next; next = next.nextSibling) {
      if (next.nodeType === Node.ELEMENT_NODE || (next.nodeValue ?? "") !== "") return false;
    }
  }
  return true;
}

// Paragraphs from the editable element; `base` is the label's colour (as
// #rrggbb, #rrggbbaa when translucent: style.ts textColorCss) and `baseSize`
// its font size, neither stored as a mark.
export function richFromDom(root: HTMLElement, base: string, baseSize: number): RichParagraph[] {
  const paragraphs: RichParagraph[] = [{ runs: [] }];
  let current = paragraphs[0] as RichParagraph;
  let pending = false;
  const newLine = (list?: ListKind) => {
    current = { ...(list && { list }), runs: [] };
    paragraphs.push(current);
    pending = false;
  };
  const visit = (node: Node, marks: RichMarks, list: ListKind | undefined) => {
    if (node.nodeType === Node.TEXT_NODE) {
      // The editable keeps white space (pre-wrap): Shift+Enter types "\n".
      const text = (node.nodeValue ?? "").replace(/ /g, " ").replace(/\r\n?/g, "\n");
      if (!text) return;
      if (pending) newLine(list);
      current.runs.push({ ...marks, text });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") {
      // A <br> after a closed line starts an empty one; one with nothing
      // after it in its line only keeps the line open; others break the line
      // within the paragraph (Shift+Enter).
      if (pending) newLine(list);
      else if (!endsLine(el, root)) current.runs.push({ ...marks, text: "\n" });
      return;
    }
    if (tag === "script" || tag === "style") return;
    const block = BLOCKS.has(tag);
    const inner =
      tag === "ul"
        ? el.hasAttribute("data-check")
          ? "check"
          : "bullet"
        : tag === "ol"
          ? "number"
          : list;
    if (block && tag !== "ul" && tag !== "ol") {
      if (current.runs.length > 0 || pending) newLine(tag === "li" ? inner : undefined);
      else if (tag === "li") current.list = inner;
      if (tag === "li" && inner === "check" && el.hasAttribute("data-done")) current.done = true;
      const after = sizeFromCss(el.style.marginBottom);
      if (after !== null) current.after = after;
    }
    const nextMarks = elementMarks(el, marks, base, baseSize);
    for (const child of el.childNodes) visit(child, nextMarks, inner);
    if (block) pending = true;
  };
  for (const child of root.childNodes) visit(child, {}, undefined);
  return normalizeRich(paragraphs);
}

// --- commands the toolbar runs on the selection inside the editable ---

function selectionRange(root: HTMLElement): Range | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  return root.contains(range.commonAncestorContainer) ? range : null;
}

function closestIn(node: Node | null, root: HTMLElement, tag: string): HTMLElement | null {
  for (let at: Node | null = node; at && at !== root; at = at.parentNode) {
    if (at.nodeType === Node.ELEMENT_NODE && (at as HTMLElement).tagName.toLowerCase() === tag) {
      return at as HTMLElement;
    }
  }
  return null;
}

function unwrap(el: HTMLElement): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

// Inline code on the selection, or off when it is in code already.
export function toggleCode(root: HTMLElement): void {
  const range = selectionRange(root);
  if (!range) return;
  const inside = closestIn(range.commonAncestorContainer, root, "code");
  if (inside) {
    unwrap(inside);
    return;
  }
  if (range.collapsed) return;
  const fragment = range.extractContents();
  for (const code of [...fragment.querySelectorAll("code")]) unwrap(code as HTMLElement);
  const code = document.createElement("code");
  code.appendChild(fragment);
  range.insertNode(code);
  const selection = window.getSelection();
  const after = document.createRange();
  after.selectNodeContents(code);
  selection?.removeAllRanges();
  selection?.addRange(after);
}

// The link the selection is in, if any.
export function linkAt(root: HTMLElement): HTMLAnchorElement | null {
  const range = selectionRange(root);
  return range
    ? (closestIn(range.commonAncestorContainer, root, "a") as HTMLAnchorElement | null)
    : null;
}

export interface ActiveMarks {
  check: boolean;
  b: boolean;
  i: boolean;
  u: boolean;
  s: boolean;
  code: boolean;
  bullet: boolean;
  number: boolean;
  link: boolean;
}

// Which marks the selection has (the toolbar's pressed buttons).
export function activeMarks(root: HTMLElement): ActiveMarks {
  const range = selectionRange(root);
  const state = (command: string) => {
    try {
      return document.queryCommandState(command);
    } catch {
      return false;
    }
  };
  return {
    check:
      !!range &&
      (() => {
        const list = closestIn(range.startContainer, root, "ul");
        return !!list?.hasAttribute("data-check");
      })(),
    b: !!range && state("bold"),
    i: !!range && state("italic"),
    u: !!range && state("underline"),
    s: !!range && state("strikeThrough"),
    code: !!range && closestIn(range.commonAncestorContainer, root, "code") !== null,
    bullet: !!range && state("insertUnorderedList"),
    number: !!range && state("insertOrderedList"),
    link: !!range && closestIn(range.commonAncestorContainer, root, "a") !== null,
  };
}

// Sets the font size (world px) of the selected text: each selected piece
// of text gets its own sized span. False when nothing is selected.
export function setFontSize(root: HTMLElement, size: number): boolean {
  const range = selectionRange(root);
  if (!range || range.collapsed) return false;
  const texts: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (range.intersectsNode(node)) texts.push(node as Text);
  }
  const spans: HTMLSpanElement[] = [];
  for (const text of texts) {
    const start = text === range.startContainer ? range.startOffset : 0;
    const end = text === range.endContainer ? range.endOffset : text.length;
    if (start >= end) continue;
    let piece = text;
    if (end < piece.length) piece.splitText(end);
    if (start > 0) piece = piece.splitText(start);
    const span = document.createElement("span");
    span.style.fontSize = sizeCss(size);
    piece.parentNode?.insertBefore(span, piece);
    span.appendChild(piece);
    spans.push(span);
  }
  const first = spans[0];
  const last = spans.at(-1);
  if (!first || !last) return false;
  const selected = document.createRange();
  selected.setStartBefore(first);
  selected.setEndAfter(last);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(selected);
  return true;
}

// The elements round where the selection starts, innermost first, up to the
// editable (not included).
function elementsAtStart(root: HTMLElement): HTMLElement[] {
  const range = selectionRange(root);
  let at: Node | null = range?.startContainer ?? null;
  if (at && at.nodeType === Node.ELEMENT_NODE && range) {
    at = at.childNodes[range.startOffset] ?? at;
  }
  const elements: HTMLElement[] = [];
  for (; at && at !== root; at = at.parentNode) {
    if (at.nodeType === Node.ELEMENT_NODE) elements.push(at as HTMLElement);
  }
  return elements;
}

// The font size (world px) where the selection starts (`baseSize` where no
// piece sets its own).
export function fontSizeAt(root: HTMLElement, baseSize: number): number {
  for (const el of elementsAtStart(root)) {
    const size = sizeFromCss(el.style.fontSize);
    if (size !== null) return size;
  }
  return baseSize;
}

// The highlight where the selection starts, as richFromDom reads it there;
// null where there is none. (The browser's own answer, backColor, goes on
// past the editable to whatever is behind it: the canvas' tone.)
export function highlightAt(root: HTMLElement): string | null {
  for (const el of elementsAtStart(root)) {
    const bg = highlightToHex(el.style.backgroundColor);
    if (bg) return bg;
  }
  return null;
}

// --- paragraphs (space after each) ---

// The editable's paragraphs in order: its lines (<div>) and list items.
export function paragraphElements(root: HTMLElement): HTMLElement[] {
  const result: HTMLElement[] = [];
  for (const child of root.children) {
    const tag = child.tagName.toLowerCase();
    if (tag === "ul" || tag === "ol") {
      for (const item of child.children) {
        if (item.tagName.toLowerCase() === "li") result.push(item as HTMLElement);
      }
    } else if (BLOCKS.has(tag)) {
      result.push(child as HTMLElement);
    }
  }
  return result;
}

// The paragraphs the selection touches (the caret's one when collapsed).
export function selectedParagraphs(root: HTMLElement): HTMLElement[] {
  const range = selectionRange(root);
  if (!range) return [];
  return paragraphElements(root).filter(
    (el) => range.intersectsNode(el) || el.contains(range.startContainer),
  );
}

// A paragraph's own space after it (world px), null when it has none.
export function paragraphAfter(el: HTMLElement): number | null {
  return sizeFromCss(el.style.marginBottom);
}

export function setParagraphAfter(el: HTMLElement, after: number | null): void {
  el.style.marginBottom = after === null ? "" : sizeCss(after);
}

// --- task lists (stickers) ---

// The selected paragraphs become tasks, or plain lines again when they all
// are tasks already. Done on the paragraphs (read, changed, written back),
// the caret put at the end of the last one.
export function toggleChecklist(root: HTMLElement, base: string, baseSize: number): void {
  const all = paragraphElements(root);
  const picked = new Set(selectedParagraphs(root).map((el) => all.indexOf(el)));
  if (picked.size === 0) return;
  const paragraphs = richFromDom(root, base, baseSize);
  if (paragraphs.length !== all.length) return;
  const tasks = [...picked].every((i) => paragraphs[i]?.list === "check");
  const next = paragraphs.map((paragraph, i) => {
    if (!picked.has(i)) return paragraph;
    const { list: _list, done: _done, ...rest } = paragraph;
    return tasks ? rest : { ...rest, list: "check" as const };
  });
  root.innerHTML = richToHtml(next);
  const last = paragraphElements(root)[Math.max(...picked)];
  if (last) {
    const range = document.createRange();
    range.selectNodeContents(last);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
}

// The task whose box was clicked (a press in an item's indent), if any.
export function taskBoxAt(
  root: HTMLElement,
  target: EventTarget | null,
  clientX: number,
): HTMLElement | null {
  const item = target instanceof Element ? target.closest("li") : null;
  if (!item || !root.contains(item) || !item.parentElement?.hasAttribute("data-check")) return null;
  return clientX < item.getBoundingClientRect().left ? item : null;
}

export function toggleTask(item: HTMLElement): void {
  item.toggleAttribute("data-done");
}
