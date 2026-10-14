import { strToU8, zipSync } from "fflate";
import type { RawNode } from "../shared/preview.ts";
import {
  PROJECT_FILE_FORMAT,
  PROJECT_FILE_VERSION,
  type ProjectManifest,
} from "../shared/project-file.ts";
import { stateNodes } from "./page-doc.ts";
import { runWorker, slots, transferList } from "./worker.ts";

export interface ExportData {
  name: string;
  pages: { name: string; nodes: RawNode[] }[];
  assets: { id: string; name: string; mime: "image/png" | "image/svg+xml"; data: Uint8Array }[];
  presets: { name: string; style: Record<string, unknown> }[];
  colors: string[];
}

// What the database holds for the file (server/db/export.ts): the pages as
// their stored documents (null: never stored, empty).
export interface StoredExport extends Omit<ExportData, "pages"> {
  pages: { name: string; state: Uint8Array | null }[];
}

const EXTENSIONS = { "image/png": "png", "image/svg+xml": "svg" } as const;

const pageFile = (nodes: RawNode[]) => strToU8(JSON.stringify({ nodes }));

// The .scribble file (shared/project-file.ts): manifest, page files, icons.
// Each page file is made when its turn comes, so only one page's nodes are
// held at a time.
function zipProjectFile(
  data: Omit<ExportData, "pages">,
  pages: { name: string; file: () => Uint8Array }[],
  now: Date,
): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const manifest: ProjectManifest = {
    format: PROJECT_FILE_FORMAT,
    version: PROJECT_FILE_VERSION,
    exportedAt: now.toISOString(),
    project: { name: data.name },
    pages: pages.map((page, index) => {
      const file = `pages/${index + 1}.json`;
      files[file] = page.file();
      return { name: page.name, file };
    }),
    assets: data.assets.map((asset) => {
      const file = `icons/${asset.id}.${EXTENSIONS[asset.mime]}`;
      files[file] = asset.data;
      return { id: asset.id, name: asset.name, mime: asset.mime, file };
    }),
    presets: data.presets,
    colors: data.colors,
  };
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));
  // Images are compressed already; JSON compresses well.
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, bytes]) => [
        path,
        [bytes, { level: path.startsWith("icons/") ? 0 : 6 }],
      ]),
    ),
  );
}

// The .scribble file of these pages' nodes.
export function buildProjectFile(data: ExportData, now = new Date()): Uint8Array {
  return zipProjectFile(
    data,
    data.pages.map((page) => ({ name: page.name, file: () => pageFile(page.nodes) })),
    now,
  );
}

// The .scribble file of the stored project: each page document decoded to
// its nodes as stored. Synchronous and CPU-bound (≈ 100 ms for 8 MB of
// pages): the API runs it off the main thread (`packProjectFile`).
export function buildStoredProjectFile(data: StoredExport, now = new Date()): Uint8Array {
  return zipProjectFile(
    data,
    data.pages.map((page) => ({
      name: page.name,
      file: () => pageFile(page.state ? stateNodes(page.state) : []),
    })),
    now,
  );
}

// What the worker (export-worker.ts) gets and answers.
export interface ExportJob {
  data: StoredExport;
  now: string;
}
export interface ExportReply {
  file: Uint8Array;
}

export const EXPORT_TIMEOUT_MS = 60_000;
export const EXPORT_HEAP_MB = 1024;

// `buildStoredProjectFile` in a worker thread, so a big project never blocks
// the process (it also serves the collab WebSockets), bounded in time and
// memory (WorkerLimitError past them). The page documents and icons are
// handed over to the worker (their buffers are detached).
export async function packProjectFile(
  data: StoredExport,
  {
    now = new Date(),
    timeoutMs = EXPORT_TIMEOUT_MS,
    heapMb = EXPORT_HEAP_MB,
  }: { now?: Date; timeoutMs?: number; heapMb?: number } = {},
): Promise<Uint8Array> {
  const transfer = transferList();
  const job: ExportJob = {
    data: {
      ...data,
      pages: data.pages.map((page) => ({
        name: page.name,
        state: page.state && transfer.own(page.state),
      })),
      assets: data.assets.map((asset) => ({ ...asset, data: transfer.own(asset.data) })),
    },
    now: now.toISOString(),
  };
  const reply = await runWorker<ExportReply>(
    new URL("./export-worker.ts", import.meta.url),
    job,
    transfer.buffers,
    { timeoutMs, heapMb },
  );
  return reply.file;
}

// Exports at once per process: each holds the project's documents and a
// worker building its file (up to EXPORT_HEAP_MB).
export const MAX_CONCURRENT_EXPORTS = 2;

// A place for one export, or null when all are taken; the returned function
// gives it back (once, however often it is called).
export const claimExportSlot = slots(MAX_CONCURRENT_EXPORTS);
