// The project's PNG archive, step by step (pure: the pages are opened and
// drawn by `open`, png-archive.ts gives it the hidden canvas editors). The
// page stays responsive and the work can be stopped: the event loop gets a
// turn before each page and each frame, the pictures are stored as they come
// (StoredZip — PNG is compressed already, so nothing is deflated again), and
// an abort ends the archive at once while the step in flight finishes and
// closes what it opened.

import { pngFileName } from "@/canvas/export-name";
import { StoredZip } from "@/lib/stored-zip";
import { nextTask, untilAborted } from "@/lib/tasks";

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

export interface ArchiveSteps {
  pages: readonly ArchivePage[];
  // Only these frames (by id; pages without frames are drawn whole).
  frames?: ReadonlySet<string>;
  open(page: ArchivePage): Promise<OpenedPage>;
  onProgress?(progress: ArchiveProgress): void;
  signal?: AbortSignal;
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
// are several pages), or the whole page when it has no frames. Rejects with
// the signal's reason as soon as it aborts; the drawing stops before the next
// step, closing the page it has open, and what was gathered is dropped.
export function archivePages(steps: ArchiveSteps): Promise<Blob> {
  return untilAborted(gather(steps), steps.signal);
}

async function gather({
  pages,
  frames: only,
  open,
  onProgress,
  signal,
}: ArchiveSteps): Promise<Blob> {
  const zip = new StoredZip();
  const used = new Set<string>();
  const folders = pages.length > 1;
  try {
    for (const [pageIndex, page] of pages.entries()) {
      await nextTask(signal);
      const opened = await open(page);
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
    return zip.finish();
  } finally {
    zip.clear();
  }
}
