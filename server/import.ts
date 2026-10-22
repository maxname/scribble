import {
  type ProjectArchive,
  ProjectFileError,
  readProjectArchive,
} from "../shared/project-file.ts";
import { StoreError } from "./db/errors.ts";
import { DEFAULT_WORKERS, runWorker, transferList, WorkerLimitError } from "./worker.ts";

export type ProjectFile = ProjectArchive;

// Opens and checks a .scribble file (shared/project-file.ts: two passes, no
// entry unpacked past its bounds, unlisted ones never inflated). A broken
// file — not a ZIP, no or a foreign manifest, another version, a missing or
// invalid page file, a page saved by a newer scribble — is a "bad_file"
// error; one that unpacks to more than the bounds an "unpacked_too_large"
// one. Icons are checked when imported, pages converted (db/import.ts).
// Synchronous and CPU-bound: the API runs it off the main thread
// (`unpackProjectFile`).
export function readProjectFile(bytes: Uint8Array): ProjectFile {
  try {
    return readProjectArchive(bytes);
  } catch (error) {
    if (!(error instanceof ProjectFileError)) throw error;
    throw error.code === "too_large"
      ? new StoreError("unpacked_too_large", `project file is too large: ${error.message}`)
      : error.code === "too_new"
        ? new StoreError("bad_file", `project file from a newer scribble: ${error.message}`)
        : new StoreError("bad_file", `not a scribble project file: ${error.message}`);
  }
}

// What the worker (import-worker.ts) answers.
export type UnpackReply =
  | { file: ProjectFile }
  | { error: { code: "bad_file" | "unpacked_too_large"; message: string } };

export const UNPACK_TIMEOUT_MS = 30_000;

// `readProjectFile` in a worker thread, so a big or hostile file never
// blocks the process (it also serves the collab WebSockets): bounded in
// memory (`heapMb`, the worker's old generation — WORKER_HEAP_MB) and time
// (`timeoutMs`); running out of either is "unpacked_too_large". The bytes
// are handed over to the worker (their buffer is detached). `signal` (the
// request's): once aborted, the worker is ended at once (WorkerCancelled).
export async function unpackProjectFile(
  bytes: Uint8Array,
  {
    timeoutMs = UNPACK_TIMEOUT_MS,
    heapMb = DEFAULT_WORKERS.heapMb,
    signal,
  }: { timeoutMs?: number; heapMb?: number; signal?: AbortSignal } = {},
): Promise<ProjectFile> {
  const transfer = transferList();
  const own = transfer.own(bytes);
  let reply: UnpackReply;
  try {
    reply = await runWorker<UnpackReply>(
      new URL("./import-worker.ts", import.meta.url),
      own,
      transfer.buffers,
      { timeoutMs, heapMb, signal },
    );
  } catch (error) {
    if (!(error instanceof WorkerLimitError)) throw error;
    throw new StoreError(
      "unpacked_too_large",
      error.limit === "time"
        ? "project file took too long to unpack"
        : "project file needs too much memory to unpack",
    );
  }
  if ("error" in reply) throw new StoreError(reply.error.code, reply.error.message);
  return reply.file;
}
