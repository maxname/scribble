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

export interface WorkerLimits {
  timeoutMs: number;
  // The worker's old generation (its JS heap).
  heapMb: number;
}

// Runs `script` in a worker thread with `data` as its workerData and
// resolves with the one message it posts, so CPU-bound work never blocks this
// process (it also serves the collab WebSockets). `transfer`: buffers in
// `data` handed over instead of copied (detached here). Out of time or
// memory: WorkerLimitError; a crash: its error. The worker is ended either
// way.
export function runWorker<T>(
  script: URL,
  data: unknown,
  transfer: readonly ArrayBuffer[],
  { timeoutMs, heapMb }: WorkerLimits,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(script, {
      workerData: data,
      transferList: [...transfer],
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
