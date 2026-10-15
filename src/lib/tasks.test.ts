import { describe, expect, it } from "vitest";
import { nextTask, pacer } from "./tasks";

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
