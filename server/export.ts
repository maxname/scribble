import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import type { RawNode } from "../shared/preview.ts";
import {
  PROJECT_FILE_FORMAT,
  PROJECT_FILE_VERSION,
  type ProjectManifest,
} from "../shared/project-file.ts";
import type { AssetMime } from "./assets.ts";
import { DEFAULT_WORKERS, runWorker, transferList } from "./worker.ts";

export interface ExportAsset {
  id: string;
  name: string;
  mime: AssetMime;
  data: Uint8Array;
}

export interface ExportStyles {
  presets: { name: string; style: Record<string, unknown> }[];
  colors: string[];
}

export interface ExportData extends ExportStyles {
  name: string;
  pages: { name: string; nodes: RawNode[] }[];
  assets: ExportAsset[];
}

// What an export holds, before anything big is read (server/db/export.ts):
// the pages and icons with the stored size of each (a page's document, an
// icon's file; 0: a page never stored), the project styles as they are.
export interface ExportPlan extends ExportStyles {
  name: string;
  pages: { id: string; name: string; bytes: number }[];
  assets: { id: string; name: string; mime: AssetMime; bytes: number }[];
}

// The stored bytes an export reads: its pages' documents and its icons
// (checked against MAX_EXPORT_MB before any of them is read).
export const exportBytes = (plan: ExportPlan): number =>
  plan.pages.reduce((sum, page) => sum + page.bytes, 0) +
  plan.assets.reduce((sum, asset) => sum + asset.bytes, 0);

// Where an export reads its big parts, a bounded piece at a time
// (server/db/export.ts).
export interface ExportSource {
  // The page's stored document in slices of at most EXPORT_SLICE_BYTES, all
  // from one snapshot (`size`: the whole document's); none when there is no
  // document. Each is handed to `each`, awaited before the next is read.
  page(pageId: string, each: (slice: Uint8Array, size: number) => Promise<void>): Promise<void>;
  // These icons' files (those still there).
  assets(ids: readonly string[]): Promise<Map<string, Uint8Array>>;
}

// A slice of a page document read at a time, and the icons read at once.
export const EXPORT_SLICE_BYTES = 4 * 1024 * 1024;
export const EXPORT_ASSET_BATCH_BYTES = 4 * 1024 * 1024;

const EXTENSIONS = { "image/png": "png", "image/svg+xml": "svg" } as const;

// Characters of page JSON compressed at a time.
const JSON_PIECE = 1024 * 1024;

// A page file, `{"nodes":[…]}`, a piece at a time: the same text as
// JSON.stringify({ nodes }), never held whole.
function* pageJson(nodes: readonly RawNode[]): Generator<string> {
  let piece = '{"nodes":[';
  for (const [index, node] of nodes.entries()) {
    piece += `${index > 0 ? "," : ""}${JSON.stringify(node) ?? "null"}`;
    if (piece.length >= JSON_PIECE) {
      yield piece;
      piece = "";
    }
  }
  yield `${piece}]}`;
}

export interface ProjectFileWriter {
  page(name: string, nodes: readonly RawNode[]): void;
  asset(asset: ExportAsset): void;
  // The manifest (of what was written), then the end of the archive.
  end(): void;
}

// The .scribble file (shared/project-file.ts), written as it goes: each page
// file and icon is compressed into the archive when it is added and handed
// to `emit` (pieces of the ZIP, in order), so only the page at hand is held;
// the manifest, listing them, comes last.
export function projectFileWriter(
  project: ExportStyles & { name: string },
  now: Date,
  emit: (chunk: Uint8Array) => void,
): ProjectFileWriter {
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    emit(chunk);
  });
  const pages: ProjectManifest["pages"] = [];
  const assets: ProjectManifest["assets"] = [];
  // JSON compresses well.
  const deflated = (path: string, pieces: Iterable<string>) => {
    const file = new ZipDeflate(path, { level: 6 });
    file.mtime = now;
    zip.add(file);
    for (const piece of pieces) file.push(strToU8(piece));
    file.push(new Uint8Array(0), true);
  };
  return {
    page(name, nodes) {
      const file = `pages/${pages.length + 1}.json`;
      pages.push({ name, file });
      deflated(file, pageJson(nodes));
    },
    asset({ id, name, mime, data }) {
      const path = `icons/${id}.${EXTENSIONS[mime]}`;
      assets.push({ id, name, mime, file: path });
      // Images are compressed already.
      const file = new ZipPassThrough(path);
      file.mtime = now;
      zip.add(file);
      file.push(data, true);
    },
    end() {
      const manifest: ProjectManifest = {
        format: PROJECT_FILE_FORMAT,
        version: PROJECT_FILE_VERSION,
        exportedAt: now.toISOString(),
        project: { name: project.name },
        pages,
        assets,
        presets: project.presets,
        colors: project.colors,
      };
      deflated("manifest.json", [JSON.stringify(manifest, null, 2)]);
      zip.end();
    },
  };
}

// The pieces as one array.
export function joinChunks(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

// The .scribble file of these pages' nodes, at once.
export function buildProjectFile(data: ExportData, now = new Date()): Uint8Array {
  const chunks: Uint8Array[] = [];
  const writer = projectFileWriter(data, now, (chunk) => chunks.push(chunk));
  for (const page of data.pages) writer.page(page.name, page.nodes);
  for (const asset of data.assets) writer.asset(asset);
  writer.end();
  return joinChunks(chunks);
}

// The worker (export-worker.ts): its workerData, what it is handed one at a
// time, what it answers.
export interface ExportJob extends ExportStyles {
  name: string;
  now: string;
}
export type ExportPart =
  // A piece of the next page's stored document (`size`: the whole one's).
  | { slice: Uint8Array; size: number }
  // That page is complete (no slices before it: it has no document).
  | { page: string }
  | { assets: ExportAsset[] }
  // Nothing more: the manifest and the end of the file.
  | { end: true };
export type ExportReply =
  // The next piece of the file.
  | { chunk: Uint8Array }
  // The part was dealt with: the next one, please.
  | { ready: true }
  // The file is complete.
  | { done: true };

export const EXPORT_TIMEOUT_MS = 60_000;

// Consecutive icons read together, EXPORT_ASSET_BATCH_BYTES at most (or one).
function assetBatches(assets: ExportPlan["assets"]): ExportPlan["assets"][] {
  const batches: ExportPlan["assets"][] = [];
  let batch: ExportPlan["assets"] = [];
  let bytes = 0;
  for (const asset of assets) {
    if (batch.length > 0 && bytes + asset.bytes > EXPORT_ASSET_BATCH_BYTES) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(asset);
    bytes += asset.bytes;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

// The .scribble file of the planned project, built in a worker thread so a
// big project never blocks the process (it also serves the collab
// WebSockets), bounded in time and memory (`heapMb`, the worker's old
// generation — WORKER_HEAP_MB; WorkerLimitError past them). The parts are
// read from `source` and handed over (their buffers detached) one at a time,
// the next only once the worker has dealt with the last: this thread holds
// one slice of a page document or one batch of icons at a time (≤ 4 MB),
// the worker one page; what comes back is the file, in pieces of ~1 MB.
// `signal` (the request's): once aborted, the worker is ended at once
// (WorkerCancelled) and nothing more is read.
export async function packProjectFile(
  plan: ExportPlan,
  source: ExportSource,
  {
    now = new Date(),
    timeoutMs = EXPORT_TIMEOUT_MS,
    heapMb = DEFAULT_WORKERS.heapMb,
    signal,
  }: { now?: Date; timeoutMs?: number; heapMb?: number; signal?: AbortSignal } = {},
): Promise<Uint8Array[]> {
  const job: ExportJob = {
    name: plan.name,
    presets: plan.presets,
    colors: plan.colors,
    now: now.toISOString(),
  };
  return runWorker(
    new URL("./export-worker.ts", import.meta.url),
    job,
    [],
    { timeoutMs, heapMb, signal },
    async (channel) => {
      const file: Uint8Array[] = [];
      // Hands a part over and waits until the worker has dealt with it,
      // keeping what it wrote of the file meanwhile.
      const send = async (part: ExportPart, transfer: readonly ArrayBuffer[] = []) => {
        channel.post(part, transfer);
        for (;;) {
          const reply = (await channel.next()) as ExportReply;
          if (!("chunk" in reply)) return;
          file.push(reply.chunk);
        }
      };
      for (const page of plan.pages) {
        await source.page(page.id, (slice, size) => {
          const transfer = transferList();
          return send({ slice: transfer.own(slice), size }, transfer.buffers);
        });
        await send({ page: page.name });
      }
      for (const batch of assetBatches(plan.assets)) {
        const found = await source.assets(batch.map((asset) => asset.id));
        const transfer = transferList();
        const assets = batch.flatMap(({ id, name, mime }) => {
          const data = found.get(id);
          return data ? [{ id, name, mime, data: transfer.own(data) }] : [];
        });
        await send({ assets }, transfer.buffers);
      }
      await send({ end: true });
      return file;
    },
  );
}
