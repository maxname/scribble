import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { PAGE_SCHEMA } from "../shared/page-schema.ts";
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
  // `schema`: the one the nodes follow (PAGE_SCHEMA when not said).
  pages: { id?: string; name: string; nodes: RawNode[]; schema?: number }[];
  components?: { id: string; name: string; nodes: RawNode[]; schema?: number; deleted?: boolean }[];
  assets: ExportAsset[];
}

// What an export holds, before anything big is read (server/db/export.ts):
// the pages and icons with the stored size of each (a page's document, an
// icon's file; 0: a page never stored), the project styles as they are.
export interface ExportPlan extends ExportStyles {
  name: string;
  pages: { id: string; name: string; bytes: number }[];
  assets: { id: string; name: string; mime: AssetMime; bytes: number }[];
  components?: { id: string; name: string; bytes: number; deleted?: boolean }[];
}

// The stored bytes an export reads, as planned: its pages' documents and its
// icons (checked against MAX_EXPORT_MB before any of them is read; what is
// read is held to it again — ExportLimits).
export const exportBytes = (plan: ExportPlan): number =>
  plan.pages.reduce((sum, page) => sum + page.bytes, 0) +
  (plan.components ?? []).reduce((sum, component) => sum + component.bytes, 0) +
  plan.assets.reduce((sum, asset) => sum + asset.bytes, 0);

// What one export may take, in bytes, whatever its plan said: `read`, the
// stored page documents and icons it reads (counted as they are read); `file`,
// the .scribble file it builds and holds until it is sent.
export interface ExportLimits {
  read: number;
  file: number;
}

// The file's own bytes beyond what it holds (pages compress, icons are stored
// as they are): ZIP headers, ~200 bytes an entry (≤ 200 pages, ≤ 500 icons),
// and the manifest (names, presets, colours), compressed.
export const EXPORT_FILE_SLACK = 1024 * 1024;

// MAX_EXPORT_MB as the limits of one export.
export const exportLimits = (maxExportMb: number): ExportLimits => ({
  read: maxExportMb * 1024 * 1024,
  file: maxExportMb * 1024 * 1024 + EXPORT_FILE_SLACK,
});

// An export that would read (`part` "read") or build ("file") more than its
// limit: found while it ran, so `bytes` is at least what it would take (what
// it had taken and the piece it refused).
export class ExportLimitError extends Error {
  readonly part: keyof ExportLimits;
  readonly limit: number;
  readonly bytes: number;

  constructor(part: keyof ExportLimits, limit: number, bytes: number) {
    super(
      `the export would ${part === "read" ? "read" : "build a file of"} more than ${limit} bytes`,
    );
    this.name = "ExportLimitError";
    this.part = part;
    this.limit = limit;
    this.bytes = bytes;
  }
}

// Bytes counted against one of the limits, each piece before it is taken
// (read, handed over, made room for): one past the limit is refused
// (ExportLimitError) and not counted.
export function exportBudget(part: keyof ExportLimits, limit: number) {
  let used = 0;
  return {
    get room() {
      return limit - used;
    },
    take(bytes: number) {
      if (bytes > limit - used) throw new ExportLimitError(part, limit, used + bytes);
      used += bytes;
    },
  };
}

// Where an export reads its big parts, a bounded piece at a time
// (server/db/export.ts).
export interface ExportSource {
  component?: ExportSource["page"];
  // The page's stored document, when it is at most `room` bytes, in slices of
  // at most EXPORT_SLICE_BYTES, all from one snapshot (`size`: the whole
  // document's), each handed to `each`, awaited before the next is read.
  // Resolves with the document's size in that snapshot (0: none): when it is
  // over `room`, nothing of it was read.
  page(
    pageId: string,
    room: number,
    each: (slice: Uint8Array, size: number) => Promise<void>,
  ): Promise<number>;
  // These icons' files (those still there) and their stored size together,
  // from one snapshot; when that is over `room`, none of them was read (no
  // files).
  assets(
    ids: readonly string[],
    room: number,
  ): Promise<{ bytes: number; files: Map<string, Uint8Array> }>;
}

// A slice of a page document read at a time, and the icons read at once.
export const EXPORT_SLICE_BYTES = 4 * 1024 * 1024;
export const EXPORT_ASSET_BATCH_BYTES = 4 * 1024 * 1024;

const EXTENSIONS = { "image/png": "png", "image/svg+xml": "svg" } as const;

// Characters of page JSON compressed at a time.
const JSON_PIECE = 1024 * 1024;

// A page file, `{"schema":1,"nodes":[…]}`, a piece at a time: the same text
// as JSON.stringify({ schema, nodes }), never held whole.
function* pageJson(nodes: readonly RawNode[], schema: number): Generator<string> {
  let piece = `{"schema":${JSON.stringify(schema)},"nodes":[`;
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
  // `schema`: the one the nodes follow (the page's, converted).
  page(name: string, nodes: readonly RawNode[], schema: number, id?: string): void;
  component(
    id: string,
    name: string,
    nodes: readonly RawNode[],
    schema: number,
    deleted?: boolean,
  ): void;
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
  const components: NonNullable<ProjectManifest["components"]> = [];
  // JSON compresses well.
  const deflated = (path: string, pieces: Iterable<string>) => {
    const file = new ZipDeflate(path, { level: 6 });
    file.mtime = now;
    zip.add(file);
    for (const piece of pieces) file.push(strToU8(piece));
    file.push(new Uint8Array(0), true);
  };
  return {
    page(name, nodes, schema, id) {
      const file = `pages/${pages.length + 1}.json`;
      pages.push({ name, file, ...(id && { id }) });
      deflated(file, pageJson(nodes, schema));
    },
    component(id, name, nodes, schema, deleted) {
      const file = `components/${components.length + 1}.json`;
      components.push({ id, name, file, ...(deleted && { deleted }) });
      deflated(file, pageJson(nodes, schema));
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
        ...(components.length && { components }),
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
  for (const page of data.pages)
    writer.page(page.name, page.nodes, page.schema ?? PAGE_SCHEMA, page.id);
  for (const component of data.components ?? [])
    writer.component(
      component.id,
      component.name,
      component.nodes,
      component.schema ?? PAGE_SCHEMA,
      component.deleted,
    );
  for (const asset of data.assets) writer.asset(asset);
  writer.end();
  return joinChunks(chunks);
}

// The worker (export-worker.ts): its workerData, what it is handed one at a
// time, what it answers.
export interface ExportJob extends ExportStyles {
  name: string;
  now: string;
  // What it may be handed and write, held to them on its own too.
  limits: ExportLimits;
}
export type ExportPart =
  // A piece of the next page's stored document (`size`: the whole one's).
  | { slice: Uint8Array; size: number }
  // That page is complete (no slices before it: it has no document).
  | { page: string; id?: string; component?: boolean; deleted?: boolean }
  | { assets: ExportAsset[] }
  // Nothing more: the manifest and the end of the file.
  | { end: true };
export type ExportReply =
  // The next piece of the file.
  | { chunk: Uint8Array }
  // The part was dealt with: the next one, please.
  | { ready: true }
  // The file is complete.
  | { done: true }
  // The part, or the file it made, would pass a limit (ExportLimitError):
  // nothing more is done.
  | { refused: { part: keyof ExportLimits; limit: number; bytes: number } };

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
// `limits`: the plan's sizes are not trusted (the project may have been
// saved since it was planned, and grown): what is read is counted as it is
// read — a page by its size in the snapshot its slices come from, before any
// of them is read and before the worker makes room for it; icons by what
// was read — and what comes back as it comes; past either limit,
// ExportLimitError, the worker ended and nothing more read. The worker holds
// itself to the same limits. `signal` (the request's): once aborted, the
// worker is ended at once (WorkerCancelled) and nothing more is read.
export async function packProjectFile(
  plan: ExportPlan,
  source: ExportSource,
  {
    limits,
    now = new Date(),
    timeoutMs = EXPORT_TIMEOUT_MS,
    heapMb = DEFAULT_WORKERS.heapMb,
    signal,
  }: {
    limits: ExportLimits;
    now?: Date;
    timeoutMs?: number;
    heapMb?: number;
    signal?: AbortSignal;
  },
): Promise<Uint8Array[]> {
  const job: ExportJob = {
    name: plan.name,
    presets: plan.presets,
    colors: plan.colors,
    now: now.toISOString(),
    limits,
  };
  return runWorker(
    new URL("./export-worker.ts", import.meta.url),
    job,
    [],
    { timeoutMs, heapMb, signal },
    async (channel) => {
      const read = exportBudget("read", limits.read);
      const written = exportBudget("file", limits.file);
      const file: Uint8Array[] = [];
      // Hands a part over and waits until the worker has dealt with it,
      // keeping what it wrote of the file meanwhile.
      const send = async (part: ExportPart, transfer: readonly ArrayBuffer[] = []) => {
        channel.post(part, transfer);
        for (;;) {
          const reply = (await channel.next()) as ExportReply;
          if ("refused" in reply) {
            const { part, limit, bytes } = reply.refused;
            throw new ExportLimitError(part, limit, bytes);
          }
          if (!("chunk" in reply)) return;
          written.take(reply.chunk.length);
          file.push(reply.chunk);
        }
      };
      for (const page of [
        ...plan.pages.map((page) => ({ ...page, component: false, deleted: false })),
        ...(plan.components ?? []).map((component) => ({ ...component, component: true })),
      ]) {
        // The size of the document being read, taken whole with its first
        // slice: the worker makes room for all of it then.
        let size: number | null = null;
        let got = 0;
        const reader = page.component ? source.component : source.page;
        if (!reader) throw new Error("component document reader is missing");
        const stored = await reader(page.id, read.room, (slice, whole) => {
          if (size === null) {
            read.take(whole);
            size = whole;
          }
          got += slice.length;
          if (whole !== size || got > size) {
            throw new Error(`page ${page.id}: its document changed while it was read`);
          }
          const transfer = transferList();
          return send({ slice: transfer.own(slice), size }, transfer.buffers);
        });
        if (size === null && stored > 0) {
          // Not read: past the room left (refused here), or else lost.
          read.take(stored);
          throw new Error(`page ${page.id}: its document was not read`);
        }
        await send({
          page: page.name,
          id: page.id,
          component: page.component,
          deleted: page.deleted,
        });
      }
      for (const batch of assetBatches(plan.assets)) {
        const found = await source.assets(
          batch.map((asset) => asset.id),
          read.room,
        );
        const files = batch.flatMap(({ id, name, mime }) => {
          const data = found.files.get(id);
          return data ? [{ id, name, mime, data }] : [];
        });
        // By what was read, and by the size the source gave (which refuses
        // a batch it did not read).
        read.take(
          Math.max(
            found.bytes,
            files.reduce((sum, asset) => sum + asset.data.length, 0),
          ),
        );
        const transfer = transferList();
        const assets = files.map((asset) => ({ ...asset, data: transfer.own(asset.data) }));
        await send({ assets }, transfer.buffers);
      }
      await send({ end: true });
      return file;
    },
  );
}
