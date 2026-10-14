import { zipSync } from "fflate";
import { pngFileName } from "@/canvas/export-name";
import { DEFAULT_STYLE } from "@/canvas/style";
import { openPageDoc } from "@/collab/open-page";

export interface ArchivePage {
  id: string;
  name: string;
}

export interface ArchiveProgress {
  page: number;
  pages: number;
  // The frame being drawn (1-based) and how many the page has (0: the page
  // has no frames and is drawn whole).
  frame: number;
  frames: number;
}

interface ArchiveOptions {
  pages: readonly ArchivePage[];
  // Stickers in the pictures too (else only the ones marked for print).
  stickers?: boolean;
  // Pixels per world px (export-size.ts; 2× by default).
  scale?: number;
  // Only these frames (by id; pages without frames are drawn whole).
  frames?: ReadonlySet<string>;
  token(): string;
  loadAsset(id: string): Promise<Blob>;
  onProgress?(progress: ArchiveProgress): void;
  signal?: AbortSignal;
}

// A name not yet used in the archive: "Схема.png", "Схема (2).png"…
function uniqueName(used: Set<string>, name: string): string {
  let candidate = name;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    candidate = name.replace(/(\.png)?$/, ` (${n})$1`);
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

// The project's pictures for documents and print: a ZIP with one PNG per
// top-level frame (in a folder per page when there are several pages), or
// the whole page when it has no frames. Drawn in the browser by a hidden,
// read-only canvas editor, page after page, exactly like the PNG export.
export async function buildPngArchive({
  pages,
  stickers = false,
  scale,
  frames: only,
  token,
  loadAsset,
  onProgress,
  signal,
}: ArchiveOptions): Promise<Blob> {
  const { CanvasEditor } = await import("@/canvas/editor");
  const files: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  const folders = pages.length > 1;

  for (const [pageIndex, page] of pages.entries()) {
    signal?.throwIfAborted();
    const { doc, close } = await openPageDoc(page.id, token);
    const host = document.createElement("div");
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
      loadAsset,
    });
    try {
      await editor.mount();
      const folder = folders ? `${pngFileName(page.name).replace(/\.png$/, "")}/` : "";
      const all = editor.topFrames();
      const frames = only ? all.filter((frame) => only.has(frame.id)) : all;
      if (all.length > 0 && frames.length === 0) continue;
      const targets = frames.length > 0 ? frames : [{ id: null, name: page.name }];
      for (const [frameIndex, target] of targets.entries()) {
        signal?.throwIfAborted();
        onProgress?.({
          page: pageIndex + 1,
          pages: pages.length,
          frame: frames.length > 0 ? frameIndex + 1 : 0,
          frames: frames.length,
        });
        const blob = await editor.exportPng(target.id ? [target.id] : [], stickers, scale);
        if (blob) {
          const name = uniqueName(used, `${folder}${pngFileName(target.name)}`);
          files[name] = new Uint8Array(await blob.arrayBuffer());
        }
      }
    } finally {
      editor.destroy();
      host.remove();
      close();
    }
  }
  // PNGs are compressed already: store them.
  const zip = zipSync(
    Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, [bytes, { level: 0 }]])),
  );
  return new Blob([zip as Uint8Array<ArrayBuffer>], { type: "application/zip" });
}
