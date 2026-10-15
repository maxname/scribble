// Builds a .scribble file for `packProjectFile` (export.ts) off the main
// thread, a part at a time: the project's name and styles come in as
// workerData; pages (their stored documents, in slices) and icons as
// messages, each answered with `ready` once written; the file goes back in
// pieces of ~1 MB (their buffers moved, not copied), and `done` after the
// last. Only the page at hand is held. Anything going wrong crashes the
// worker and reaches the caller as an "error" event.
import { parentPort, workerData } from "node:worker_threads";
import {
  type ExportJob,
  type ExportPart,
  type ExportReply,
  joinChunks,
  projectFileWriter,
} from "./export.ts";
import { stateNodes } from "./page-doc.ts";

const PIECE_BYTES = 1024 * 1024;

const port = parentPort;
if (!port) throw new Error("export-worker.ts runs as a worker thread");
const job = workerData as ExportJob;

const reply = (message: ExportReply, transfer: ArrayBuffer[] = []) =>
  port.postMessage(message, transfer);

// What was written of the file and not sent yet.
let written: Uint8Array[] = [];
let writtenBytes = 0;
const send = () => {
  if (writtenBytes === 0) return;
  const chunk = joinChunks(written);
  written = [];
  writtenBytes = 0;
  reply({ chunk }, [chunk.buffer as ArrayBuffer]);
};
const writer = projectFileWriter(job, new Date(job.now), (chunk) => {
  written.push(chunk);
  writtenBytes += chunk.length;
  if (writtenBytes >= PIECE_BYTES) send();
});

// The page being read: its stored document, filled slice by slice.
let state: Uint8Array | null = null;
let filled = 0;

port.on("message", (part: ExportPart) => {
  if ("slice" in part) {
    state ??= new Uint8Array(part.size);
    if (filled + part.slice.length > state.length) throw new Error("page document slices overflow");
    state.set(part.slice, filled);
    filled += part.slice.length;
  } else if ("page" in part) {
    if (state && filled !== state.length) throw new Error("page document is incomplete");
    const nodes = state ? stateNodes(state) : [];
    state = null;
    filled = 0;
    writer.page(part.page, nodes);
  } else if ("assets" in part) {
    for (const asset of part.assets) writer.asset(asset);
  } else {
    writer.end();
  }
  send();
  reply("end" in part ? { done: true } : { ready: true });
});
