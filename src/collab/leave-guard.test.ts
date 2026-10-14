import { describe, expect, it } from "vitest";
import { createLeaveGuard } from "./leave-guard";

const leave = (target: EventTarget) => {
  const event = new Event("beforeunload", { cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("createLeaveGuard", () => {
  it("asks before leaving while any document holds it", () => {
    const target = new EventTarget();
    const guard = createLeaveGuard(target);
    expect(leave(target)).toBe(false);

    const releaseA = guard.hold();
    const releaseB = guard.hold();
    expect(leave(target)).toBe(true);

    releaseA();
    // Released twice: still one holder left.
    releaseA();
    expect(leave(target)).toBe(true);

    releaseB();
    expect(leave(target)).toBe(false);
  });
});
