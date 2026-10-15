import { describe, expect, it } from "vitest";
import { liveWorkers, runWorker, WorkerCancelled } from "./worker.ts";

// A worker that never answers.
const SPIN = new URL("data:text/javascript,for(;;){}");
const LIMITS = { timeoutMs: 30_000, heapMb: 64 };

describe("runWorker", () => {
  it("ends the worker as soon as the request is gone, and settles once it is", async () => {
    const abort = new AbortController();
    const run = runWorker(SPIN, null, [], { ...LIMITS, signal: abort.signal });
    expect(liveWorkers()).toBe(1);
    // Busy in its loop by now.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const started = performance.now();
    abort.abort("Client connection prematurely closed.");
    await expect(run).rejects.toBeInstanceOf(WorkerCancelled);
    // Gone when the caller hears of it, not seconds later (the 30 s limit).
    expect(liveWorkers()).toBe(0);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("does not start a worker for a request already gone", async () => {
    const abort = new AbortController();
    abort.abort();
    const run = runWorker(SPIN, null, [], { ...LIMITS, signal: abort.signal });
    expect(liveWorkers()).toBe(0);
    await expect(run).rejects.toBeInstanceOf(WorkerCancelled);
  });

  it("ends a worker out of time, and stops listening to the request", async () => {
    const abort = new AbortController();
    await expect(
      runWorker(SPIN, null, [], { timeoutMs: 50, heapMb: 64, signal: abort.signal }),
    ).rejects.toMatchObject({ limit: "time" });
    expect(liveWorkers()).toBe(0);
    // A later abort changes nothing.
    abort.abort();
  });
});
