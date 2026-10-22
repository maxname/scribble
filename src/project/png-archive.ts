import { DEFAULT_STYLE } from "@/canvas/style";
import { openPageDoc } from "@/collab/open-page";
import type { ZipSink } from "@/lib/stored-zip";
import {
  type ArchivePage,
  type ArchiveProgress,
  archivePages,
  type OpenedPage,
} from "./archive-pages";

export type { ArchivePage, ArchiveProgress };

interface ArchiveOptions<T> {
  pages: readonly ArchivePage[];
  // Stickers in the pictures too (else only the ones marked for print).
  stickers?: boolean;
  // Pixels per world px (export-size.ts; 2× by default).
  scale?: number;
  // Only these frames (by id; pages without frames are drawn whole).
  frames?: ReadonlySet<string>;
  // Where the archive goes, and the most bytes it may take there
  // (archive-pages.ts).
  sink: ZipSink<T>;
  limit?: number;
  token(): string;
  loadAsset(id: string): Promise<Blob>;
  onProgress?(progress: ArchiveProgress): void;
  // Stops the drawing: the archive rejects at once, the page open at the
  // time is closed after the picture in flight (archive-pages.ts).
  signal?: AbortSignal;
}

// The project's pictures for documents and print (archive-pages.ts), drawn in
// the browser by a hidden, read-only canvas editor per page, exactly like the
// PNG export, and written to `sink` one by one.
export function buildPngArchive<T>({
  pages,
  stickers = false,
  scale,
  frames,
  sink,
  limit,
  token,
  loadAsset,
  onProgress,
  signal,
}: ArchiveOptions<T>): Promise<T> {
  return archivePages({
    pages,
    frames,
    sink,
    limit,
    onProgress,
    signal,
    open: (page) => openHidden(page, { stickers, scale, token, loadAsset }),
  });
}

// The page's document in a read-only editor off screen (marked
// `data-png-archive` while it is open).
async function openHidden(
  page: ArchivePage,
  options: Pick<ArchiveOptions<unknown>, "stickers" | "scale" | "token" | "loadAsset">,
): Promise<OpenedPage> {
  const { CanvasEditor } = await import("@/canvas/editor");
  const { doc, close } = await openPageDoc(page.id, options.token);
  const host = document.createElement("div");
  host.dataset.pngArchive = "";
  Object.assign(host.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: "800px",
    height: "600px",
    pointerEvents: "none",
  });
  document.body.appendChild(host);
  const editor = new CanvasEditor(host, doc, {
    readOnly: true,
    dark: false,
    defaultStyle: DEFAULT_STYLE,
    onChange: () => {},
    loadAsset: options.loadAsset,
  });
  const done = () => {
    editor.destroy();
    host.remove();
    close();
  };
  try {
    await editor.mount();
  } catch (error) {
    done();
    throw error;
  }
  return {
    frames: editor.topFrames(),
    draw: (frame) => editor.exportPng(frame ? [frame] : [], options.stickers, options.scale),
    close: done,
  };
}
