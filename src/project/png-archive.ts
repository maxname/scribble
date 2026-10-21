import type { ComponentIndex } from "@/canvas/components";
import { DEFAULT_STYLE, type StylePreset } from "@/canvas/style";
import { openPageDoc } from "@/collab/open-page";
import type { ZipSink } from "@/lib/stored-zip";
import {
  type ArchivePage,
  type ArchiveProgress,
  archivePages,
  type OpenedPage,
} from "./archive-pages";

export type { ArchivePage, ArchiveProgress };

// The project as its stamps and links between sheets see it: its name and
// every page's sheets, from the thumbnails (no other page is opened).
export interface ArchiveProject {
  name: string;
  pages: { id: string; frames: { id: string; name: string }[] }[];
}

interface ArchiveOptions<T> {
  pages: readonly ArchivePage[];
  project?: ArchiveProject;
  // The project's named styles (a legend lists the blocks wearing one).
  presets?: readonly StylePreset[];
  // The project's components: instances drawn as their masters (components.ts).
  components?: ComponentIndex;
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
  // An icon's image (give it the signal too: a stop drops what is loading).
  loadAsset(id: string): Promise<Blob>;
  onProgress?(progress: ArchiveProgress): void;
  // The archive is being saved: too late to stop (archive-pages.ts).
  onSaving?(): void;
  // Stops the drawing: a page still opening at once, a picture being drawn
  // once it is done; then its page is closed, what was written dropped and
  // the archive rejects — unless it is being saved already
  // (archive-pages.ts).
  signal?: AbortSignal;
}

// The project's pictures for documents and print (archive-pages.ts), drawn in
// the browser by a hidden, read-only canvas editor per page, exactly like the
// PNG export, and written to `sink` one by one.
export function buildPngArchive<T>({
  pages,
  project,
  presets,
  components,
  stickers = false,
  scale,
  frames,
  sink,
  limit,
  token,
  loadAsset,
  onProgress,
  onSaving,
  signal,
}: ArchiveOptions<T>): Promise<T> {
  return archivePages({
    pages,
    frames,
    sink,
    limit,
    onProgress,
    onSaving,
    signal,
    open: (page, stop) =>
      openHidden(page, { project, presets, components, stickers, scale, token, loadAsset }, stop),
  });
}

// The page's document in a read-only editor off screen (marked
// `data-png-archive` while it is open); `signal` stops it while it opens.
async function openHidden(
  page: ArchivePage,
  options: Pick<
    ArchiveOptions<unknown>,
    "project" | "presets" | "components" | "stickers" | "scale" | "token" | "loadAsset"
  >,
  signal?: AbortSignal,
): Promise<OpenedPage> {
  const { CanvasEditor } = await import("@/canvas/editor");
  const { doc, close } = await openPageDoc(page.id, options.token, signal);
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
    if (options.project) editor.setProjectInfo({ ...options.project, pageId: page.id });
    if (options.presets) editor.setPresets(options.presets);
    if (options.components) editor.setComponents(options.components);
    await editor.mount();
    signal?.throwIfAborted();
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
