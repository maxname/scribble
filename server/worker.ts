import { Worker } from "node:worker_threads";

// A worker that ran out of time or memory.
export class WorkerLimitError extends Error {
  readonly limit: "time" | "memory";

  constructor(limit: WorkerLimitError["limit"]) {
    super(limit === "time" ? "worker took too long" : "worker ran out of memory");
    this.name = "WorkerLimitError";
    this.limit = limit;
  }
}

// The request a worker served went away (its signal was aborted): the worker
// was ended without an answer.
export class WorkerCancelled extends Error {
  constructor() {
    super("the request was cancelled");
    this.name = "WorkerCancelled";
  }
}

export interface WorkerLimits {
  timeoutMs: number;
  // The worker's old generation (its JS heap).
  heapMb: number;
  // The request it serves: once aborted, the worker is ended (WorkerCancelled).
  signal?: AbortSignal;
}

// Worker threads started and not yet exited (the tests check that none is
// left behind).
let live = 0;
export const liveWorkers = () => live;

// How project files are read and built off the main thread (import.ts,
// export.ts): each in a worker of its own, `heapMb` of JS heap at most, and
// `maxConcurrent` of them — imports and exports together — at once per
// process (config.ts: WORKER_HEAP_MB, MAX_CONCURRENT_PROJECT_FILES).
export interface WorkerConfig {
  heapMb: number;
  maxConcurrent: number;
}

// Sized for the server's default memory limit (768 Mi in the Helm chart).
// The heap bounds the JS objects only: the bytes a worker reads and writes
// (the file, its unpacked pages, the page documents, the zip) live outside
// it. Measured at the bounds (a page document or page file of 32 MB, 20 000
// nodes): exporting such a page takes up to ~190 MB of heap for long texts
// and ~250 MB for many short rich-text runs, the process peaking ~650 MB
// above its own; importing one such page takes < 128 MB of heap, four of
// them (128 MB of pages) fit in 256 MB with the process ~600 MB above its
// own, and more is refused as unpacked_too_large (the import's bounds, 32 MB
// a page and 256 MB in all, would need ~384 MB of heap and ~1 GB of
// process). So one at a time with 256 MB fits a 768 Mi pod beside the
// server (~100–150 MB); each more at once needs ~700 MB more. Heaps far
// below 128 MB may abort the whole process instead of the worker.
export const DEFAULT_WORKERS: WorkerConfig = { heapMb: 256, maxConcurrent: 1 };

// Runs `script` in a worker thread with `data` as its workerData and
// resolves with the one message it posts, so CPU-bound work never blocks this
// process (it also serves the collab WebSockets). `transfer`: buffers in
// `data` handed over instead of copied (detached here). Out of time or
// memory: WorkerLimitError; `signal` aborted: WorkerCancelled; a crash: its
// error. The worker is ended either way, and the promise settles only once
// its thread is gone, so a slot given back then has its memory back too.
export function runWorker<T>(
  script: URL,
  data: unknown,
  transfer: readonly ArrayBuffer[],
  { timeoutMs, heapMb, signal }: WorkerLimits,
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new WorkerCancelled());
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(script, {
      workerData: data,
      transferList: [...transfer],
      resourceLimits: { maxOldGenerationSizeMb: heapMb },
    });
    live++;
    worker.once("exit", () => {
      live--;
    });
    let done = false;
    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      void worker.terminate().then(settle, settle);
    };
    const cancel = () => finish(() => reject(new WorkerCancelled()));
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => finish(() => reject(new WorkerLimitError("time"))), timeoutMs);
    worker.once("message", (reply: T) => finish(() => resolve(reply)));
    worker.once("error", (error: Error & { code?: string }) =>
      finish(() =>
        reject(error.code === "ERR_WORKER_OUT_OF_MEMORY" ? new WorkerLimitError("memory") : error),
      ),
    );
    worker.once("exit", (code) =>
      finish(() => reject(new Error(`worker stopped (exit code ${code})`))),
    );
  });
}

// Buffers to hand over to a worker: `own(bytes)` is `bytes`, or a copy when
// it does not span a buffer of its own (so that nothing else — Node's shared
// Buffer pool — is detached with it); `buffers` are the ones to transfer.
export function transferList() {
  const buffers = new Set<ArrayBuffer>();
  return {
    own(bytes: Uint8Array): Uint8Array {
      const whole =
        bytes.buffer instanceof ArrayBuffer &&
        bytes.byteOffset === 0 &&
        bytes.byteLength === bytes.buffer.byteLength &&
        !buffers.has(bytes.buffer);
      const own = whole ? bytes : new Uint8Array(bytes);
      buffers.add(own.buffer as ArrayBuffer);
      return own;
    },
    get buffers(): ArrayBuffer[] {
      return [...buffers];
    },
  };
}

// At most `max` of something at once per process (imports, exports): a place,
// or null when all are taken; the returned function gives it back (once,
// however often it is called).
export function slots(max: number): () => (() => void) | null {
  let taken = 0;
  return () => {
    if (taken >= max) return null;
    taken++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      taken--;
    };
  };
}
