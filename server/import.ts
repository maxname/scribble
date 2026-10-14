import { Worker } from "node:worker_threads";
import {
  type ProjectArchive,
  ProjectFileError,
  readProjectArchive,
} from "../shared/project-file.ts";
import { StoreError } from "./db/errors.ts";

export type ProjectFile = ProjectArchive;

// Opens and checks a .scribble file (shared/project-file.ts: two passes, no
// entry unpacked past its bounds, unlisted ones never inflated). A broken
// file — not a ZIP, no or a foreign manifest, another version, a missing or
// invalid page file — is a "bad_file" error; one that unpacks to more than
// the bounds an "unpacked_too_large" one. Icons are checked when imported.
// Synchronous and CPU-bound: the API runs it off the main thread
// (`unpackProjectFile`).
export function readProjectFile(bytes: Uint8Array): ProjectFile {
  try {
    return readProjectArchive(bytes);
  } catch (error) {
    if (!(error instanceof ProjectFileError)) throw error;
    throw error.code === "too_large"
      ? new StoreError("unpacked_too_large", `project file is too large: ${error.message}`)
      : new StoreError("bad_file", `not a scribble project file: ${error.message}`);
  }
}

// What the worker (import-worker.ts) answers.
export type UnpackReply =
  | { file: ProjectFile }
  | { error: { code: "bad_file" | "unpacked_too_large"; message: string } };

export const UNPACK_TIMEOUT_MS = 30_000;
export const UNPACK_HEAP_MB = 1024;

// `readProjectFile` in a worker thread, so a big or hostile file never
// blocks the process (it also serves the collab WebSockets): bounded in
// memory (`heapMb`, the worker's old generation) and time (`timeoutMs`);
// running out of either is "unpacked_too_large". The bytes are handed over
// to the worker (their buffer is detached).
export function unpackProjectFile(
  bytes: Uint8Array,
  { timeoutMs = UNPACK_TIMEOUT_MS, heapMb = UNPACK_HEAP_MB } = {},
): Promise<ProjectFile> {
  const own =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./import-worker.ts", import.meta.url), {
      workerData: own,
      transferList: [own.buffer as ArrayBuffer],
      resourceLimits: { maxOldGenerationSizeMb: heapMb },
    });
    let done = false;
    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      void worker.terminate();
      settle();
    };
    const tooLarge = (why: string) => new StoreError("unpacked_too_large", why);
    const timer = setTimeout(
      () => finish(() => reject(tooLarge("project file took too long to unpack"))),
      timeoutMs,
    );
    worker.once("message", (reply: UnpackReply) =>
      finish(() =>
        "file" in reply
          ? resolve(reply.file)
          : reject(new StoreError(reply.error.code, reply.error.message)),
      ),
    );
    worker.once("error", (error: Error & { code?: string }) =>
      finish(() =>
        reject(
          error.code === "ERR_WORKER_OUT_OF_MEMORY"
            ? tooLarge("project file needs too much memory to unpack")
            : error,
        ),
      ),
    );
    worker.once("exit", (code) =>
      finish(() => reject(new Error(`project file worker stopped (exit code ${code})`))),
    );
  });
}

// Imports at once per process: each holds a file (≤ 50 MB) and what it
// unpacks to until its transaction ends.
export const MAX_CONCURRENT_IMPORTS = 2;
let imports = 0;

// A place for one import, or null when all are taken; the returned function
// gives it back (once, however often it is called).
export function claimImportSlot(): (() => void) | null {
  if (imports >= MAX_CONCURRENT_IMPORTS) return null;
  imports++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    imports--;
  };
}
