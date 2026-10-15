import { ACCESS_CHANGED, ACCESS_UNVERIFIED, TOKEN_EXPIRED } from "@shared/collab-access";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ACCESS_RETRY_MAX_MS,
  ACCESS_RETRY_MIN_MS,
  accessRetry,
  accessRetryDelay,
  deniedForNow,
} from "./access-retry";

describe("accessRetryDelay", () => {
  it("doubles from 2 s up to 30 s, half of it jittered", () => {
    const low = Array.from({ length: 8 }, (_, attempt) => accessRetryDelay(attempt, () => 0));
    const high = Array.from({ length: 8 }, (_, attempt) => accessRetryDelay(attempt, () => 1));
    expect(high).toEqual([2000, 4000, 8000, 16_000, 30_000, 30_000, 30_000, 30_000]);
    expect(low).toEqual(high.map((delay) => delay / 2));
    expect(high[0]).toBe(ACCESS_RETRY_MIN_MS);
    expect(Math.max(...high)).toBe(ACCESS_RETRY_MAX_MS);
    const some = accessRetryDelay(2, () => 0.5);
    expect(some).toBeGreaterThan(4000);
    expect(some).toBeLessThan(8000);
  });
});

describe("deniedForNow", () => {
  it("tells access the server could not confirm from refusals", () => {
    expect(deniedForNow(ACCESS_UNVERIFIED.reason)).toBe(true);
    expect(deniedForNow(ACCESS_CHANGED.reason)).toBe(false);
    expect(deniedForNow(TOKEN_EXPIRED.reason)).toBe(false);
    expect(deniedForNow("permission-denied")).toBe(false);
  });
});

describe("accessRetry", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    vi.useFakeTimers();
    const provider = {
      isAuthenticated: false,
      sendToken: vi.fn(async () => {}),
      startSync: vi.fn(),
    };
    const socket = { connected: true };
    const delays: number[] = [];
    const retry = accessRetry(provider, {
      delay: (attempt) => {
        delays.push(attempt);
        return 1000 * (attempt + 1);
      },
      connected: () => socket.connected,
    });
    return { provider, socket, delays, retry };
  }

  it("authenticates again, later each time, while the server cannot confirm the access", async () => {
    const { provider, delays, retry } = setup();
    expect(retry.denied(ACCESS_UNVERIFIED.reason)).toBe(true);
    await vi.advanceTimersByTimeAsync(999);
    expect(provider.sendToken).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(provider.sendToken).toHaveBeenCalledOnce();
    expect(provider.startSync).toHaveBeenCalledOnce();

    expect(retry.denied(ACCESS_UNVERIFIED.reason)).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(provider.sendToken).toHaveBeenCalledTimes(2);
    expect(delays).toEqual([0, 1]);

    // In: the next outage starts over from the first delay.
    retry.authenticated();
    retry.denied(ACCESS_UNVERIFIED.reason);
    expect(delays).toEqual([0, 1, 0]);
  });

  it("does not retry refusals", async () => {
    const { provider, retry } = setup();
    for (const reason of [ACCESS_CHANGED.reason, TOKEN_EXPIRED.reason, "permission-denied"]) {
      expect(retry.denied(reason)).toBe(false);
    }
    await vi.advanceTimersByTimeAsync(60_000);
    expect(provider.sendToken).not.toHaveBeenCalled();
  });

  it("leaves it to the provider once it is in, or while the socket is down (it authenticates on reconnect)", async () => {
    const { provider, socket, retry } = setup();
    retry.denied(ACCESS_UNVERIFIED.reason);
    socket.connected = false;
    await vi.advanceTimersByTimeAsync(1000);
    socket.connected = true;
    retry.denied(ACCESS_UNVERIFIED.reason);
    provider.isAuthenticated = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(provider.sendToken).not.toHaveBeenCalled();
  });

  it("cancels what is planned when it is in or stopped", async () => {
    const { provider, retry } = setup();
    retry.denied(ACCESS_UNVERIFIED.reason);
    retry.authenticated();
    retry.denied(ACCESS_UNVERIFIED.reason);
    retry.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(provider.sendToken).not.toHaveBeenCalled();
  });
});
