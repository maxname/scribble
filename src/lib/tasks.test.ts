import { describe, expect, it } from "vitest";
import { nextTask, pacer, untilAborted } from "./tasks";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("nextTask", () => {
  it("lets other tasks run first", async () => {
    const order: string[] = [];
    setTimeout(() => order.push("other"), 0);
    await nextTask();
    order.push("after");
    expect(order).toEqual(["other", "after"]);
  });

  it("throws when the signal aborted meanwhile", async () => {
    const controller = new AbortController();
    const turn = nextTask(controller.signal);
    controller.abort();
    await expect(turn).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("pacer", () => {
  it("yields only once the budget is spent", async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 0);
    try {
      const pace = pacer(undefined, 1000);
      await pace();
      await pace();
      expect(ticks).toBe(0);
      const spent = pacer(undefined, 0);
      await spent();
      expect(ticks).toBeGreaterThan(0);
    } finally {
      clearInterval(timer);
    }
  });

  it("throws when aborted, within the budget too", async () => {
    const controller = new AbortController();
    const pace = pacer(controller.signal, 1000);
    controller.abort();
    await expect(pace()).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("untilAborted", () => {
  it("is the work's result", async () => {
    const controller = new AbortController();
    await expect(untilAborted(Promise.resolve(7), controller.signal)).resolves.toBe(7);
    await expect(
      untilAborted(Promise.reject(new Error("broken")), controller.signal),
    ).rejects.toThrow("broken");
  });

  it("rejects as soon as the signal aborts, the work still going", async () => {
    const controller = new AbortController();
    const work = deferred<number>();
    const result = untilAborted(work.promise, controller.signal);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    // What the work does later changes nothing (and is not unhandled).
    work.reject(new Error("late"));
  });

  it("rejects at once when already aborted", async () => {
    const controller = new AbortController();
    controller.abort(new Error("stopped"));
    await expect(untilAborted(new Promise(() => {}), controller.signal)).rejects.toThrow("stopped");
  });
});
