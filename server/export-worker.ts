// Builds a .scribble file for `packProjectFile` (export.ts) off the main
// thread, a part at a time: the project's name and styles come in as
// workerData; pages (their stored documents, in slices) and icons as
// messages, each answered with `ready` once written; the file goes back in
// pieces of ~1 MB (their buffers moved, not copied), and `done` after the
// last. Pages are written converted to the current schema (migratedPage).
// Only the page at hand is held. It holds itself to the job's limits
// too, whatever it is handed: a page document is counted whole before room
// is made for it, icons as they come, the file as it is written; past one,
// it answers `refused` and does nothing more (the caller ends it). Anything
// else going wrong crashes the worker and reaches the caller as an "error"
// event.
import { parentPort, workerData } from "node:worker_threads";
import { PAGE_SCHEMA } from "../shared/page-schema.ts";
import {
  type ExportJob,
  ExportLimitError,
  type ExportPart,
  type ExportReply,
  exportBudget,
  joinChunks,
  projectFileWriter,
} from "./export.ts";
import { migratedPage } from "./page-doc.ts";

const PIECE_BYTES = 1024 * 1024;

const port = parentPort;
if (!port) throw new Error("export-worker.ts runs as a worker thread");
const job = workerData as ExportJob;

const reply = (message: ExportReply, transfer: ArrayBuffer[] = []) =>
  port.postMessage(message, transfer);

const read = exportBudget("read", job.limits.read);
const written = exportBudget("file", job.limits.file);

// What was written of the file and not sent yet.
let unsent: Uint8Array[] = [];
let unsentBytes = 0;
const send = () => {
  if (unsentBytes === 0) return;
  const chunk = joinChunks(unsent);
  unsent = [];
  unsentBytes = 0;
  reply({ chunk }, [chunk.buffer as ArrayBuffer]);
};
const writer = projectFileWriter(job, new Date(job.now), (chunk) => {
  written.take(chunk.length);
  unsent.push(chunk);
  unsentBytes += chunk.length;
  if (unsentBytes >= PIECE_BYTES) send();
});

// The page being read: its stored document, filled slice by slice.
let state: Uint8Array | null = null;
let filled = 0;

function take(part: ExportPart) {
  if ("slice" in part) {
    if (!state) {
      read.take(part.size);
      state = new Uint8Array(part.size);
    }
    if (filled + part.slice.length > state.length) throw new Error("page document slices overflow");
    state.set(part.slice, filled);
    filled += part.slice.length;
  } else if ("page" in part) {
    if (state && filled !== state.length) throw new Error("page document is incomplete");
    // Read converted (a page not opened since a schema step is stored as it
    // was), with the schema it follows then.
    const { schema, nodes } = state ? migratedPage(state) : { schema: PAGE_SCHEMA, nodes: [] };
    state = null;
    filled = 0;
    if (part.component && part.id)
      writer.component(part.id, part.page, nodes, schema, part.deleted);
    else writer.page(part.page, nodes, schema, part.id);
  } else if ("assets" in part) {
    read.take(part.assets.reduce((sum, asset) => sum + asset.data.length, 0));
    for (const asset of part.assets) writer.asset(asset);
  } else {
    writer.end();
  }
}

let refused = false;
port.on("message", (part: ExportPart) => {
  if (refused) return;
  try {
    take(part);
  } catch (error) {
    if (!(error instanceof ExportLimitError)) throw error;
    refused = true;
    state = null;
    unsent = [];
    reply({ refused: { part: error.part, limit: error.limit, bytes: error.bytes } });
    return;
  }
  send();
  reply("end" in part ? { done: true } : { ready: true });
});
