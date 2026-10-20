import { readNodes } from "@/canvas/doc";
import { openSourceSet } from "@/canvas/project-source-pool";
import type { ProjectSources } from "@/canvas/project-sources";
import type { StylePreset } from "@/canvas/style";
import { DEFAULT_STYLE } from "@/canvas/style";
import { openPageDoc, openProjectDoc } from "@/collab/open-page";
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
  sourcePages?: readonly ArchivePage[];
  components?: readonly ArchivePage[];
  projectName?: string;
  presets?: readonly StylePreset[];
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
export async function buildPngArchive<T>({
  pages,
  sourcePages = pages,
  components = [],
  projectName = "",
  presets = [],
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
  const opened = await openSourceSet(
    sourcePages,
    components,
    (name, stop) => openProjectDoc(name, token, stop),
    signal,
  ).catch(async (error) => {
    await sink.abort();
    throw error;
  });
  try {
    return await archivePages({
      pages,
      frames,
      sink,
      limit,
      onProgress,
      onSaving,
      signal,
      open: (page, stop) =>
        openHidden(
          page,
          { stickers, scale, token, loadAsset, sources: opened.sources, projectName, presets },
          stop,
        ),
    });
  } finally {
    opened.close();
  }
}

// The page's document in a read-only editor off screen (marked
// `data-png-archive` while it is open); `signal` stops it while it opens.
async function openHidden(
  page: ArchivePage,
  options: Pick<ArchiveOptions<unknown>, "stickers" | "scale" | "token" | "loadAsset"> & {
    sources: ProjectSources;
    projectName: string;
    presets: readonly StylePreset[];
  },
  signal?: AbortSignal,
): Promise<OpenedPage> {
  const { CanvasEditor } = await import("@/canvas/editor");
  const shared = options.sources.pages.find((source) => source.id === page.id);
  const { doc, close } = shared
    ? { doc: shared.doc, close() {} }
    : await openPageDoc(page.id, options.token, signal);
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
    editor.setProjectInfo({
      name: options.projectName,
      pageId: page.id,
      pages: options.sources.pages.map((source) => ({
        id: source.id,
        frames: readNodes(source.doc)
          .filter((node) => node.type === "frame" && !node.parent)
          .map((node) => ({ id: node.id, name: node.text })),
      })),
    });
    editor.setProjectSources(options.sources);
    editor.setPresets(options.presets);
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
