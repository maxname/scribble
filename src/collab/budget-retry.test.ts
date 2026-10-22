import { ACCESS_UNVERIFIED, TOKEN_EXPIRED } from "@shared/collab-access";
import {
  BUDGET_UNAVAILABLE,
  DOCUMENT_TOO_LARGE,
  MESSAGE_TOO_BIG,
  UPDATE_TOO_LARGE,
} from "@shared/collab-limits";
import { afterEach, describe, expect, it, vi } from "vitest";
import { accessRetryDelay } from "./access-retry";
import { budgetRetry, sizeUnverified } from "./budget-retry";
import { collabRefusal } from "./refusal";

describe("the close codes of the size checks", () => {
  it("tells a size that could not be checked from refusals", () => {
    expect(sizeUnverified(BUDGET_UNAVAILABLE.code)).toBe(true);
    expect(collabRefusal(BUDGET_UNAVAILABLE.code)).toBeNull();
    for (const code of [DOCUMENT_TOO_LARGE.code, UPDATE_TOO_LARGE.code, MESSAGE_TOO_BIG]) {
      expect(sizeUnverified(code)).toBe(false);
      expect(collabRefusal(code)).not.toBeNull();
    }
    for (const code of [ACCESS_UNVERIFIED.code, TOKEN_EXPIRED.code, 1000, 1006]) {
      expect(sizeUnverified(code)).toBe(false);
    }
  });

  it("is a code of its own, apart from the refusals and the access codes", () => {
    const others = [
      DOCUMENT_TOO_LARGE.code,
      UPDATE_TOO_LARGE.code,
      MESSAGE_TOO_BIG,
      ACCESS_UNVERIFIED.code,
      TOKEN_EXPIRED.code,
    ];
    expect(others).not.toContain(BUDGET_UNAVAILABLE.code);
    expect(BUDGET_UNAVAILABLE.code).toBeGreaterThanOrEqual(4000);
    expect(BUDGET_UNAVAILABLE.code).toBeLessThan(5000);
  });
});

describe("budgetRetry", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    vi.useFakeTimers();
    const socket = { connect: vi.fn(async () => {}), disconnect: vi.fn() };
    const attempts: number[] = [];
    const retry = budgetRetry(socket, {
      delay: (attempt) => {
        attempts.push(attempt);
        return 1000 * (attempt + 1);
      },
    });
    return { socket, attempts, retry };
  }

  it("keeps the socket down and connects again, later each time, while the size cannot be checked", async () => {
    const { socket, attempts, retry } = setup();
    expect(retry.disconnected(BUDGET_UNAVAILABLE.code)).toBe(true);
    // At once: the socket's own reconnect (a second later) is not planned.
    expect(socket.disconnect).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(999);
    expect(socket.connect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.connect).toHaveBeenCalledOnce();

    expect(retry.disconnected(BUDGET_UNAVAILABLE.code)).toBe(true);
    await vi.advanceTimersByTimeAsync(1999);
    expect(socket.connect).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.connect).toHaveBeenCalledTimes(2);
    expect(attempts).toEqual([0, 1]);

    // Saved: the next outage starts over from the first delay.
    retry.saved();
    retry.disconnected(BUDGET_UNAVAILABLE.code);
    expect(attempts).toEqual([0, 1, 0]);
  });

  it("plans one attempt for a close heard twice (a provider that owns its socket)", async () => {
    const { socket, attempts, retry } = setup();
    retry.disconnected(BUDGET_UNAVAILABLE.code);
    retry.disconnected(BUDGET_UNAVAILABLE.code);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(socket.connect).toHaveBeenCalledOnce();
    expect(attempts).toEqual([0]);
  });

  it("leaves other closes to the provider (refusals start over, the rest reconnect at once)", async () => {
    const { socket, retry } = setup();
    for (const code of [DOCUMENT_TOO_LARGE.code, UPDATE_TOO_LARGE.code, 1006, 4401]) {
      expect(retry.disconnected(code)).toBe(false);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(socket.connect).not.toHaveBeenCalled();
  });

  it("cancels the planned attempt when stopped", async () => {
    const { socket, retry } = setup();
    retry.disconnected(BUDGET_UNAVAILABLE.code);
    retry.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(socket.connect).not.toHaveBeenCalled();
  });

  it("waits as access retries do: 2 s doubling to 30 s, half of it jittered", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1);
    const socket = { connect: vi.fn(async () => {}), disconnect: vi.fn() };
    const retry = budgetRetry(socket);
    const waits = [2000, 4000, 8000, 16_000, 30_000, 30_000];
    expect(waits).toEqual(waits.map((_, attempt) => accessRetryDelay(attempt, () => 1)));
    for (const [i, wait] of waits.entries()) {
      retry.disconnected(BUDGET_UNAVAILABLE.code);
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(socket.connect).toHaveBeenCalledTimes(i);
      await vi.advanceTimersByTimeAsync(1);
      expect(socket.connect).toHaveBeenCalledTimes(i + 1);
    }
    vi.restoreAllMocks();
  });
});
