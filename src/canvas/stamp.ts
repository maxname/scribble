// The sheet's stamp (pure, the design's sheet 11): title, project, version,
// status, date, author, approver and the sheet's number — a frame's field
// (`stamp`, present = on), drawn by the frame in its bottom-left or
// bottom-right corner (a full table), or as one line across its bottom for
// narrow frames and slides. Its fields live in it; the title and the project
// default to the frame's and the project's names, the number is counted
// across the project's sheets (its top-level frames, page after page).
import type { SheetCorner } from "./frames";
import { type MaybePlaced, placedReadingOrder } from "./reading-order";

export const STAMP_STATUSES = ["draft", "review", "approved", "archived"] as const;
export type StampStatus = (typeof STAMP_STATUSES)[number];

export const STAMP_STATUS_INFO: Record<
  StampStatus,
  { name: string; fill: string; text: string; dot: string }
> = {
  draft: { name: "Черновик", fill: "#f2efed", text: "#3b3430", dot: "#a8a09b" },
  review: { name: "На согласовании", fill: "#fcf3d2", text: "#5c4500", dot: "#d2ae3c" },
  approved: { name: "Согласовано", fill: "#e3f2ea", text: "#14532d", dot: "#2f8f5b" },
  archived: { name: "В архиве", fill: "#e6eefb", text: "#1e3a6e", dot: "#7fa0da" },
};

export interface StampFields {
  // One line instead of the full table.
  line?: true;
  title?: string;
  project?: string;
  version?: string;
  status?: StampStatus;
  // yyyy-mm-dd.
  date?: string;
  author?: string;
  approver?: string;
}

// The frame's stamp: its fields and the corner it is pinned to.
export interface FrameStamp extends StampFields {
  corner: SheetCorner;
}

export const STAMP_TEXT_FIELDS = ["title", "project", "version", "author", "approver"] as const;

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

export function parseStamp(value: unknown): StampFields {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const fields: StampFields = {};
  if (raw.line === true) fields.line = true;
  for (const key of STAMP_TEXT_FIELDS) {
    const field = text(raw[key], key === "title" ? 160 : 80);
    if (field) fields[key] = field;
  }
  if ((STAMP_STATUSES as readonly unknown[]).includes(raw.status)) {
    fields.status = raw.status as StampStatus;
  }
  if (typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)) fields.date = raw.date;
  return fields;
}

// A frame's stamp from untrusted data (null: none).
export function parseFrameStamp(value: unknown): FrameStamp | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const corner = (value as { corner?: unknown }).corner === "left" ? "left" : "right";
  return { corner, ...parseStamp(value) };
}

// «13.10.2026».
export function stampDate(iso: string | undefined): string {
  if (!iso) return "";
  const [year, month, day] = iso.split("-");
  return `${day}.${month}.${year}`;
}

// A date typed in the panel («13.10.2026», «1.2.26», «2026-10-13») as
// yyyy-mm-dd; "" clears it; null: not a date.
export function parseStampDate(typed: string): string | null | "" {
  const words = typed.trim();
  if (!words) return "";
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(words);
  const ru = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(words);
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : ru
      ? [Number(ru[3]) + ((ru[3] as string).length === 2 ? 2000 : 0), Number(ru[2]), Number(ru[1])]
      : [0, 0, 0];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    !year ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export interface SheetNumber {
  n: number;
  of: number;
}

// The number of the sheet a frame is: the frames of earlier pages, then this
// page's frames in reading order (top to bottom, left to right), out of all
// of them. `frames`: this page's top-level frames; `before`, `after`: how
// many sheets the other pages have.
export function sheetNumber(
  frameId: string,
  frames: readonly ({ id: string } & MaybePlaced)[],
  before: number,
  after: number,
): SheetNumber | null {
  const sorted = placedReadingOrder(frames);
  const index = sorted.findIndex((frame) => frame.id === frameId);
  if (index === -1) return null;
  return { n: before + index + 1, of: before + sorted.length + after };
}

export interface StampValues {
  title: string;
  project: string;
  version: string;
  status: StampStatus | null;
  date: string;
  author: string;
  approver: string;
  sheet: SheetNumber | null;
}

// What the stamp shows: its fields, the frame's and project's names where
// it has none.
export function stampValues(
  fields: StampFields,
  defaults: { title: string; project: string; sheet: SheetNumber | null },
): StampValues {
  return {
    title: fields.title ?? defaults.title,
    project: fields.project ?? defaults.project,
    version: fields.version ?? "",
    status: fields.status ?? null,
    date: stampDate(fields.date),
    author: fields.author ?? "",
    approver: fields.approver ?? "",
    sheet: defaults.sheet,
  };
}

// The panel's heading under «Штамп» when it is picked: its view and the
// sheet's number («Полный · лист 1 из 3»).
export function stampCaption(fields: StampFields, values: StampValues): string {
  const view = fields.line ? "Строка" : "Полный";
  return values.sheet ? `${view} · лист ${values.sheet.n} из ${values.sheet.of}` : view;
}

// --- the project's sheets (stamps' numbers, links between sheets) ---

export interface SheetRef {
  pageId: string;
  frameId: string;
  name: string;
  // 1-based, across the project.
  n: number;
}

// Every sheet of the project in order: the pages' top-level frames in
// reading order (reading-order.ts, as the export lists them), this page's
// live ones in place of its thumbnail's.
export function projectSheets(
  pages: readonly { id: string; frames: readonly ({ id: string; name: string } & MaybePlaced)[] }[],
  pageId: string,
  live: readonly ({ id: string; name: string } & MaybePlaced)[],
): SheetRef[] {
  const here = placedReadingOrder(live);
  const sheets: SheetRef[] = [];
  for (const page of pages) {
    for (const frame of page.id === pageId ? here : placedReadingOrder(page.frames)) {
      sheets.push({ pageId: page.id, frameId: frame.id, name: frame.name, n: sheets.length + 1 });
    }
  }
  // A page not yet in the project's list (just made): its sheets at the end.
  if (!pages.some((page) => page.id === pageId)) {
    for (const frame of here) {
      sheets.push({ pageId, frameId: frame.id, name: frame.name, n: sheets.length + 1 });
    }
  }
  return sheets;
}

// «Лист 3 · Дашборды».
export function sheetLabel(sheet: SheetRef): string {
  return `Лист ${sheet.n} · ${sheet.name}`;
}
