import { HocuspocusProvider } from "@hocuspocus/provider";
import { zipSync } from "fflate";
import * as Y from "yjs";
import { pngFileName } from "@/canvas/export-name";
import { DEFAULT_STYLE } from "@/canvas/style";
import { COLLAB_URL } from "@/collab/config";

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
  token(): string;
  loadAsset(id: string): Promise<Blob>;
  onProgress?(progress: ArchiveProgress): void;
  signal?: AbortSignal;
}

const SYNC_TIMEOUT = 20_000;

// Opens a page document read-only-ish (nothing is written) and resolves once
// it is in.
function openPage(id: string, token: () => string): Promise<{ doc: Y.Doc; close(): void }> {
  const doc = new Y.Doc();
  return new Promise((resolve, reject) => {
    const provider = new HocuspocusProvider({
      url: COLLAB_URL,
      name: `page:${id}`,
      document: doc,
      token,
      onSynced: () => {
        clearTimeout(timer);
        resolve({
          doc,
          close: () => {
            provider.destroy();
            doc.destroy();
          },
        });
      },
      onAuthenticationFailed: () => {
        clearTimeout(timer);
        provider.destroy();
        doc.destroy();
        reject(new Error("Нет доступа к странице"));
      },
    });
    const timer = setTimeout(() => {
      provider.destroy();
      doc.destroy();
      reject(new Error("Страница не загрузилась"));
    }, SYNC_TIMEOUT);
  });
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
    const { doc, close } = await openPage(page.id, token);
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
      const frames = editor.topFrames();
      const targets = frames.length > 0 ? frames : [{ id: null, name: page.name }];
      for (const [frameIndex, target] of targets.entries()) {
        signal?.throwIfAborted();
        onProgress?.({
          page: pageIndex + 1,
          pages: pages.length,
          frame: frames.length > 0 ? frameIndex + 1 : 0,
          frames: frames.length,
        });
        const blob = await editor.exportPng(target.id ? [target.id] : []);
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
