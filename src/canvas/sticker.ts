// Stickers (pure): working notes on top of the diagram — a question, a task,
// an explanation. A sticker is a block of type "sticker" with a `note`: its
// colour (its own, brighter palette), size, who wrote it and when, whether it
// is printed, and the element it is attached to. It has no border but a
// shadow and a folded corner, takes no part in lines, frames or layout, and
// stays out of print and PNG unless asked.
import type { Box, Point } from "./geometry";
import type { NodeStyle } from "./style";

export const STICKER_COLORS = [
  "yellow",
  "orange",
  "pink",
  "violet",
  "blue",
  "green",
  "gray",
  "white",
] as const;
export type StickerColor = (typeof STICKER_COLORS)[number];

export interface StickerTone {
  name: string;
  fill: string;
  text: string;
  // The dashed tie to the element it is attached to.
  tie: string;
}

export const STICKER_TONES: Record<StickerColor, StickerTone> = {
  yellow: { name: "Жёлтый", fill: "#fef1b6", text: "#5c4500", tie: "#c9a227" },
  orange: { name: "Оранжевый", fill: "#fde5d2", text: "#7c3a0e", tie: "#d98a4e" },
  pink: { name: "Розовый", fill: "#fbe0e6", text: "#7a1f3d", tie: "#d47a92" },
  violet: { name: "Фиолетовый", fill: "#ece4fb", text: "#4c1d95", tie: "#9a7fdc" },
  blue: { name: "Голубой", fill: "#ddebfb", text: "#1e3a6e", tie: "#6f97d6" },
  green: { name: "Зелёный", fill: "#ddf2e3", text: "#14532d", tie: "#5fa679" },
  gray: { name: "Серый", fill: "#eeebe8", text: "#3b3430", tie: "#a39a94" },
  white: { name: "Белый", fill: "#ffffff", text: "#28211d", tie: "#a39a94" },
};

// The white sticker keeps a hairline so it does not vanish on a white sheet.
export const WHITE_STICKER_BORDER = "#e5e0dc";

export const STICKER_SIZES = ["s", "m", "l", "auto"] as const;
export type StickerSize = (typeof STICKER_SIZES)[number];

// S, M (the default), L; "auto" keeps the width and grows with the text.
export const STICKER_BOXES: Record<Exclude<StickerSize, "auto">, [number, number]> = {
  s: [160, 120],
  m: [206, 172],
  l: [280, 220],
};

export const STICKER_FONT = 13.5;
export const STICKER_FONT_LARGE = 17;
export const STICKER_LINE_HEIGHT = 1.45;
// Padding: top, right, bottom, left.
export const STICKER_PADDING = [12, 14, 10, 14] as const;
// The folded corner's size.
export const STICKER_FOLD = 24;
// The footer (author and date): its height and the gap above it.
export const STICKER_FOOTER = 18;
export const STICKER_GAP = 10;
// The «Агент» label of a note the agent left.
export const STICKER_AGENT_LABEL = 16;
// The shortest an auto-sized sticker gets.
export const STICKER_MIN_HEIGHT = 64;

export interface StickerAuthor {
  id: string;
  name: string;
}

export interface StickerNote {
  color: StickerColor;
  size: StickerSize;
  // Text at 17px instead of 13.5px.
  large?: true;
  // Who wrote it (absent: the agent, or unknown).
  author?: StickerAuthor;
  // Left by the agent: «Агент» on top, no author.
  agent?: true;
  // When it was written (ISO).
  at?: string;
  // Author and date hidden.
  hideMeta?: true;
  // Printed and exported to PNG.
  print?: true;
  // The element it is attached to: it moves with it and goes when it goes.
  attached?: string;
}

const isColor = (value: unknown): value is StickerColor =>
  (STICKER_COLORS as readonly unknown[]).includes(value);
const isSize = (value: unknown): value is StickerSize =>
  (STICKER_SIZES as readonly unknown[]).includes(value);
const shortString = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

// A note from untrusted data (a remote document, the clipboard); missing or
// odd fields fall back to a plain yellow M sticker.
export function parseNote(value: unknown): StickerNote {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const author = raw.author as Record<string, unknown> | undefined;
  const at = raw.at;
  return {
    color: isColor(raw.color) ? raw.color : "yellow",
    size: isSize(raw.size) ? raw.size : "m",
    ...(raw.large === true && { large: true as const }),
    ...(author &&
      shortString(author.id, 100) &&
      typeof author.name === "string" && {
        author: { id: author.id, name: author.name.slice(0, 120) },
      }),
    ...(raw.agent === true && { agent: true as const }),
    ...(typeof at === "string" && at.length <= 40 && !Number.isNaN(Date.parse(at)) && { at }),
    ...(raw.hideMeta === true && { hideMeta: true as const }),
    ...(raw.print === true && { print: true as const }),
    ...(shortString(raw.attached, 100) && { attached: raw.attached }),
  };
}

// The label style a sticker's look gives (the canvas draws its text with
// the block text machinery).
export function stickerStyle(note: StickerNote): Partial<NodeStyle> {
  const tone = STICKER_TONES[note.color];
  return {
    fillColor: tone.fill,
    fillStyle: "solid",
    strokeStyle: "none",
    textColor: tone.text,
    fontFamily: "sans",
    fontSize: note.large ? STICKER_FONT_LARGE : STICKER_FONT,
    lineHeight: STICKER_LINE_HEIGHT,
    paragraphSpacing: 0,
    textAlign: "left",
    verticalAlign: "top",
    bold: false,
    italic: false,
    underline: false,
    shadow: false,
  };
}

export function hasFooter(note: StickerNote): boolean {
  return !note.hideMeta && !note.agent && !!note.author;
}

// Where the text goes: inside the padding, below the «Агент» label, above
// the footer.
export function stickerTextBox(box: Box, note: StickerNote): Box {
  const [top, right, bottom, left] = STICKER_PADDING;
  const above = note.agent ? STICKER_AGENT_LABEL + 4 : 0;
  const below = hasFooter(note) ? STICKER_FOOTER + STICKER_GAP : 0;
  return {
    x: box.x + left,
    y: box.y + top + above,
    width: Math.max(1, box.width - left - right),
    height: Math.max(1, box.height - top - bottom - above - below),
  };
}

// The height an auto-sized sticker needs for text of `textHeight`.
export function autoHeight(note: StickerNote, textHeight: number): number {
  const [top, , bottom] = STICKER_PADDING;
  const above = note.agent ? STICKER_AGENT_LABEL + 4 : 0;
  const below = hasFooter(note) ? STICKER_FOOTER + STICKER_GAP : 0;
  return Math.max(STICKER_MIN_HEIGHT, Math.ceil(top + above + textHeight + below + bottom));
}

// The outline: a rectangle with its bottom-right corner folded away.
export function stickerOutline(box: Box): Point[] {
  const fold = Math.min(STICKER_FOLD, box.width / 3, box.height / 3);
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  return [
    { x: box.x, y: box.y },
    { x: right, y: box.y },
    { x: right, y: bottom - fold },
    { x: right - fold, y: bottom },
    { x: box.x, y: bottom },
  ];
}

// The fold: the triangle over the cut corner (its right angle at top left).
export function stickerFold(box: Box): Point[] {
  const fold = Math.min(STICKER_FOLD, box.width / 3, box.height / 3);
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  return [
    { x: right - fold, y: bottom - fold },
    { x: right, y: bottom - fold },
    { x: right - fold, y: bottom },
  ];
}

const DAY = 86_400_000;
const time = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
const date = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short" });

// «10:12», «вчера», «12 окт.».
export function noteWhen(iso: string | undefined, now: number): string {
  if (!iso) return "";
  const at = new Date(iso);
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(new Date(now)) - start(at)) / DAY);
  if (days <= 0) return time.format(at);
  if (days === 1) return "вчера";
  return date.format(at);
}

// «Ирина К. · вчера» («Вы» for one's own).
export function noteByline(note: StickerNote, me: string | null, now: number): string {
  const who = note.author ? (note.author.id === me ? "Вы" : note.author.name) : "";
  return [who, noteWhen(note.at, now)].filter(Boolean).join(" · ");
}

// Where the tie to the attached element runs: from the sticker's side facing
// it to the element's side facing the sticker (horizontal tangents, as in
// the design); the dot sits on the element.
export function stickerTie(sticker: Box, target: Box): { from: Point; to: Point } {
  const sc = sticker.x + sticker.width / 2;
  const tc = target.x + target.width / 2;
  const leftOf = tc < sc;
  const y = (box: Box) => box.y + Math.min(box.height / 2, 40);
  return {
    from: { x: leftOf ? sticker.x : sticker.x + sticker.width, y: y(sticker) },
    to: { x: leftOf ? target.x + target.width : target.x, y: target.y + target.height / 2 },
  };
}
