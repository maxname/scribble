// The project's PNG archive, step by step (pure: the pages are opened and
// drawn by `open`, png-archive.ts gives it the hidden canvas editors). The
// page stays responsive and the work can be stopped: the event loop gets a
// turn before each page and each frame, the pictures are stored as they come
// (StoredZip — PNG is compressed already, so nothing is deflated again) into
// a sink — a file being written (Chromium) or memory, within a limit. A stop
// drops what was written at once and the step in flight (a picture being
// drawn; a page being opened stops with it) finishes and closes what it
// opened; once the archive is being saved (the sink's close: a file put in
// place) it is too late to stop.

import { pngFileName } from "@/canvas/export-name";
import { type ArchiveTooLarge, StoredZip, ZIP_MAX_BYTES, type ZipSink } from "@/lib/stored-zip";
import { nextTask } from "@/lib/tasks";

export interface ArchivePage {
  id: string;
  name: string;
}

// A page opened for drawing.
export interface OpenedPage {
  // Its top-level frames in z-order.
  frames: readonly { id: string; name: string }[];
  // A frame's picture, or the whole page's (null); null when nothing is drawn.
  draw(frame: string | null): Promise<Blob | null>;
  close(): void;
}

export interface ArchiveProgress {
  page: number;
  pages: number;
  // The frame being drawn (1-based) and how many the page has (0: the page
  // has no frames and is drawn whole).
  frame: number;
  frames: number;
}

export interface ArchiveSteps<T> {
  pages: readonly ArchivePage[];
  // Only these frames (by id; pages without frames are drawn whole).
  frames?: ReadonlySet<string>;
  // Opens a page; `signal` (the archive's) stops a page still opening.
  open(page: ArchivePage, signal?: AbortSignal): Promise<OpenedPage>;
  // Where the archive goes (stored-zip.ts `memorySink`, download.ts
  // `fileSink`): what the archive resolves to.
  sink: ZipSink<T>;
  // The most bytes it may take (ARCHIVE_MEMORY_LIMIT in memory; ZIP's own
  // 4 GB at most): past it the archive rejects with ArchiveTooLarge.
  limit?: number;
  onProgress?(progress: ArchiveProgress): void;
  // Every picture is in and the archive is being saved (the sink's close):
  // from here a stop can no longer undo it.
  onSaving?(): void;
  signal?: AbortSignal;
}

// About how many bytes a frame's PNG takes per pixel of the frame at its
// scale. Diagrams are mostly flat colour and empty space, which PNG packs
// tightly; measured on Chromium's export (bytes per frame pixel): simple
// sheets ≈ 0.03, dense ones (30 library shapes with gradients, shadows and
// lines; a sheet of text; pattern fills) 0.14–0.18 at 1×, 0.09–0.10 at 2×,
// 0.07–0.09 at 3×. On the high side: it warns before anything is drawn,
// the limit itself is checked on the real bytes as they come.
export const PNG_BYTES_PER_PIXEL = 0.15;
// A picture's local header and directory record (a long Cyrillic name).
const ENTRY_BYTES = 256;
const END_BYTES = 22;
// The most an archive built in memory may take. Every picture is held until
// it is saved, and the browsers that cannot write a file as it is made
// (Firefox, Safari — on a tablet too) may run out of memory past it.
export const ARCHIVE_MEMORY_LIMIT = 512 * 1024 * 1024;

// The archive's limit: ZIP's own when it is written to a file as it is
// made, else what memory can hold.
export const archiveLimit = (toFile: boolean): number =>
  toFile ? ZIP_MAX_BYTES : ARCHIVE_MEMORY_LIMIT;

// About how big the archive of these pictures comes out, in bytes (each
// picture's size in px at its scale, export-size.ts; null when unknown — a
// page without frames, drawn whole — counts its headers only).
export function archiveEstimate(
  pictures: readonly ({ width: number; height: number } | null)[],
): number {
  return pictures.reduce(
    (sum, picture) =>
      sum +
      ENTRY_BYTES +
      (picture ? Math.round(picture.width * picture.height * PNG_BYTES_PER_PIXEL) : 0),
    END_BYTES,
  );
}

// "640 КБ", "1,2 МБ", "1,2 ГБ".
export function formatBytes(bytes: number): string {
  const decimal = (value: number) => value.toLocaleString("ru", { maximumFractionDigits: 1 });
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${decimal(bytes / 1024 / 1024)} МБ`;
  }
  return `${decimal(bytes / 1024 / 1024 / 1024)} ГБ`;
}

// Where the archive goes and how it is drawn, for what to say about its size.
export interface ArchiveTarget {
  // Written to a file as it is made (else built in memory).
  toFile: boolean;
  // The pictures' scale (1× is suggested when it is more).
  scale: number;
}

const advice = (scale: number) =>
  scale > 1 ? "Выберите меньше фреймов или масштаб 1×." : "Выберите меньше фреймов.";

// Why an archive of about `bytes` is not built (null when it can be):
// «Архив получится около 1,2 ГБ — больше, чем можно собрать в памяти
// браузера (до 512 МБ). Выберите меньше фреймов или масштаб 1×.»
export function archiveTooLargeText(
  bytes: number,
  { toFile, scale }: ArchiveTarget,
): string | null {
  const limit = archiveLimit(toFile);
  if (bytes <= limit) return null;
  const why = toFile
    ? `больше ${formatBytes(limit)}, предела ZIP-архива`
    : `больше, чем можно собрать в памяти браузера (до ${formatBytes(limit)})`;
  return `Архив получится около ${formatBytes(bytes)} — ${why}. ${advice(scale)}`;
}

// The archive outgrew its limit while it was drawn (StoredZip's
// ArchiveTooLarge): «Архив вырос больше 512 МБ — больше не собрать в памяти
// браузера. Выберите меньше фреймов или масштаб 1×.»
export function archiveOutgrewText(error: ArchiveTooLarge, scale: number): string {
  const why =
    error.limit >= ZIP_MAX_BYTES ? "это предел ZIP-архива" : "больше не собрать в памяти браузера";
  return `Архив вырос больше ${formatBytes(error.limit)} — ${why}. ${advice(scale)}`;
}

// «Страница 2 из 5 · фрейм 3 из 8».
export function progressLabel({ page, pages, frame, frames }: ArchiveProgress): string {
  const where = `Страница ${page} из ${pages}`;
  return frames > 0 ? `${where} · фрейм ${frame} из ${frames}` : where;
}

// How much is done when this frame starts, 0…1 (pages count equally).
export function progressShare({ page, pages, frame, frames }: ArchiveProgress): number {
  const within = frames > 0 ? (frame - 1) / frames : 0;
  return pages > 0 ? Math.min(1, Math.max(0, (page - 1 + within) / pages)) : 0;
}

// A name not yet used in the archive: "Схема.png", "Схема (2).png"…
export function uniqueName(used: Set<string>, name: string): string {
  let candidate = name;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    candidate = name.replace(/(\.png)?$/, ` (${n})$1`);
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

// A ZIP with one PNG per top-level frame (in a folder per page when there
// are several pages), or the whole page when it has no frames, written to
// `sink` picture by picture. Settles once the work is over. Stopped (the
// signal aborts) before the archive is being saved: what was written is
// dropped at once (a file picked to be replaced keeps what it had), the
// drawing stops after the step in flight, closing the page it has open, and
// it rejects with the signal's reason. Stopped while it is being saved: too
// late — it resolves as if not stopped (or rejects with the close's
// failure). A failure drops it too.
export async function archivePages<T>({
  pages,
  frames: only,
  open,
  sink,
  limit,
  onProgress,
  onSaving,
  signal,
}: ArchiveSteps<T>): Promise<T> {
  const zip = new StoredZip(sink, { limit });
  let saving = false;
  const drop = () => {
    if (!saving) void zip.abort().catch(() => {});
  };
  signal?.addEventListener("abort", drop, { once: true });
  const used = new Set<string>();
  const folders = pages.length > 1;
  try {
    for (const [pageIndex, page] of pages.entries()) {
      await nextTask(signal);
      const opened = await open(page, signal);
      try {
        signal?.throwIfAborted();
        const frames = only ? opened.frames.filter((frame) => only.has(frame.id)) : opened.frames;
        if (opened.frames.length > 0 && frames.length === 0) continue;
        const folder = folders ? `${pngFileName(page.name).replace(/\.png$/, "")}/` : "";
        const targets = frames.length > 0 ? frames : [{ id: null, name: page.name }];
        for (const [frameIndex, target] of targets.entries()) {
          await nextTask(signal);
          onProgress?.({
            page: pageIndex + 1,
            pages: pages.length,
            frame: frames.length > 0 ? frameIndex + 1 : 0,
            frames: frames.length,
          });
          const picture = await opened.draw(target.id);
          signal?.throwIfAborted();
          if (picture) {
            await zip.add(
              uniqueName(used, `${folder}${pngFileName(target.name)}`),
              picture,
              signal,
            );
          }
        }
      } finally {
        opened.close();
      }
    }
    return await zip.finish(signal, () => {
      saving = true;
      onSaving?.();
    });
  } catch (error) {
    // Being saved, it cannot be dropped any more (this waits for the close).
    await zip.abort().catch(() => {});
    // Stopped before it was saved: whichever step noticed (a refused write
    // too), that is why.
    throw signal?.aborted && !saving ? signal.reason : error;
  } finally {
    signal?.removeEventListener("abort", drop);
  }
}

// Frames in reading order — top to bottom, then left to right, as the page
// panel and the sheets' numbers go (canvas/stamp.ts `sheetNumber`); those
// without a place (thumbnails stored before they had one) after them, in the
// order given.
export function readingOrder<T extends { x?: number; y?: number }>(frames: readonly T[]): T[] {
  const placed = frames.filter((frame) => frame.x !== undefined && frame.y !== undefined);
  const rest = frames.filter((frame) => frame.x === undefined || frame.y === undefined);
  placed.sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0));
  return [...placed, ...rest];
}
