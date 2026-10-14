// Builds a .scribble file for `packProjectFile` (export.ts) off the main
// thread: the stored project comes in as workerData, the file goes back as
// one message (its buffer moved, not copied). Anything going wrong crashes
// the worker and reaches the caller as an "error" event.
import { parentPort, workerData } from "node:worker_threads";
import { buildStoredProjectFile, type ExportJob, type ExportReply } from "./export.ts";

const job = workerData as ExportJob;
const reply: ExportReply = { file: buildStoredProjectFile(job.data, new Date(job.now)) };
parentPort?.postMessage(reply, [reply.file.buffer as ArrayBuffer]);
