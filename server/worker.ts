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
  // The most an export may read, in MB of stored page documents and icons
  // (config.ts: MAX_EXPORT_MB): checked by the stored sizes before anything
  // is read, and again by what is read as it is read; the file it builds
  // may be this much and 1 MB more (export.ts: exportLimits).
  maxExportMb: number;
}

// Sized for the server's default memory limit (768 Mi in the Helm chart).
// The heap bounds the JS objects only: the bytes a worker reads and writes
// (the file, its unpacked pages, the page documents, the zip) live outside
// it. Import, measured at its bounds: one page file of 32 MB takes < 128 MB
// of heap, four of them (128 MB of pages) fit in 256 MB with the process
// ~600 MB above its own, and more is refused as unpacked_too_large (the
// import's bounds, 32 MB a page and 256 MB in all, would need ~384 MB of
// heap and ~1 GB of process). Export (export.ts): the worker holds one page
// at a time — a 32 MB document takes up to ~190 MB of heap for long texts,
// ~250 MB for many short rich-text runs (more is export_too_large) — this
// thread a 4 MB slice of it and the file being built and sent, which is
// about what was read (icons as they are, pages compressed 3–10×); both are
// held to `maxExportMb` as they go, whatever the plan said (what is read,
// a page counted whole before room is made for it; the file, with 1 MB for
// the archive's own structure): measured RSS above the process's own +300 MB for
// 265 MB of pages and icons read (a 42 MB file), +365 MB for seven 35 MB
// pages, +486 MB at the 256 MB bound with 240 MB of icons that do not
// compress. So one at a time with 256 MB of heap and 256 MB of export fits
// a 768 Mi pod beside the server (~100–150 MB); each more at once needs
// ~700 MB more. Heaps far below 128 MB may abort the whole process instead
// of the worker.
export const DEFAULT_WORKERS: WorkerConfig = { heapMb: 256, maxConcurrent: 1, maxExportMb: 256 };

// This thread's side of a conversation with a worker (runWorker).
export interface WorkerChannel {
  // `transfer`: buffers in `message` handed over instead of copied.
  post(message: unknown, transfer?: readonly ArrayBuffer[]): void;
  // The worker's next message, in order.
  next(): Promise<unknown>;
}

// The conversation is over (the worker was ended): what it still sends or
// waits for fails with this.
class WorkerGone extends Error {
  constructor() {
    super("the worker was ended");
    this.name = "WorkerGone";
  }
}

// Runs `script` in a worker thread with `data` as its workerData, so
// CPU-bound work never blocks this process (it also serves the collab
// WebSockets), and resolves with what `talk` makes of its messages — by
// default the first one. `transfer`: buffers in `data` handed over instead
// of copied (detached here). Out of time (the whole conversation) or memory:
// WorkerLimitError; `signal` aborted: WorkerCancelled; a crash or `talk`
// failing: that error. The worker is ended either way, and the promise
// settles only once its thread is gone, so a slot given back then has its
// memory back too.
export function runWorker<T>(
  script: URL,
  data: unknown,
  transfer: readonly ArrayBuffer[],
  { timeoutMs, heapMb, signal }: WorkerLimits,
  talk: (channel: WorkerChannel) => Promise<T> = (channel) => channel.next() as Promise<T>,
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
    const inbox: unknown[] = [];
    let waiting: { resolve(message: unknown): void; reject(error: Error): void } | null = null;
    let done = false;
    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      waiting?.reject(new WorkerGone());
      waiting = null;
      inbox.length = 0;
      void worker.terminate().then(settle, settle);
    };
    const fail = (error: Error) => finish(() => reject(error));
    const cancel = () => fail(new WorkerCancelled());
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => fail(new WorkerLimitError("time")), timeoutMs);
    worker.on("message", (message: unknown) => {
      if (done) return;
      if (waiting) {
        const { resolve } = waiting;
        waiting = null;
        resolve(message);
      } else {
        inbox.push(message);
      }
    });
    worker.once("error", (error: Error & { code?: string }) =>
      fail(error.code === "ERR_WORKER_OUT_OF_MEMORY" ? new WorkerLimitError("memory") : error),
    );
    // Node hands over a worker's last messages right before its exit, in the
    // same turn: what `talk` makes of them settles in later microtasks, so the
    // exit counts as a failure only after those (it is a no-op once settled).
    worker.once("exit", (code) =>
      setImmediate(() => fail(new Error(`worker stopped (exit code ${code})`))),
    );
    const channel: WorkerChannel = {
      post(message, list = []) {
        if (done) throw new WorkerGone();
        worker.postMessage(message, [...list]);
      },
      next() {
        if (inbox.length > 0) return Promise.resolve(inbox.shift());
        if (done) return Promise.reject(new WorkerGone());
        return new Promise((resolve, reject) => {
          waiting = { resolve, reject };
        });
      },
    };
    Promise.resolve()
      .then(() => talk(channel))
      .then(
        (value) => finish(() => resolve(value)),
        (error: Error) => fail(error),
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
