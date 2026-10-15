import { afterEach, describe, expect, it, vi } from "vitest";
import { openPageDoc } from "./open-page";

// The providers made, with the options they were given; none ever reaches a
// server: a test syncs one by calling its `onSynced`.
const providers = vi.hoisted(
  () => [] as { options: { onSynced(): void }; destroy: ReturnType<typeof vi.fn> }[],
);

vi.mock("@hocuspocus/provider", () => ({
  HocuspocusProvider: class {
    readonly options: { onSynced(): void };
    readonly destroy = vi.fn();
    hasUnsyncedChanges = false;
    constructor(options: { onSynced(): void }) {
      this.options = options;
      providers.push(this);
    }
    on() {}
    off() {}
  },
}));

afterEach(() => {
  providers.length = 0;
});

describe("openPageDoc", () => {
  it("stops while the page is still opening when its signal aborts", async () => {
    const controller = new AbortController();
    const opening = openPageDoc("p1", () => "token", controller.signal);
    expect(providers).toHaveLength(1);
    controller.abort();
    await expect(opening).rejects.toBe(controller.signal.reason);
    expect(providers[0]?.destroy).toHaveBeenCalledTimes(1);
  });

  it("opens nothing when stopped already", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(openPageDoc("p1", () => "token", controller.signal)).rejects.toBe(
      controller.signal.reason,
    );
    expect(providers).toHaveLength(0);
  });

  it("is the caller's once opened: the signal no longer closes it", async () => {
    const controller = new AbortController();
    const opening = openPageDoc("p1", () => "token", controller.signal);
    providers[0]?.options.onSynced();
    const page = await opening;
    controller.abort();
    expect(providers[0]?.destroy).not.toHaveBeenCalled();
    page.close();
    expect(providers[0]?.destroy).toHaveBeenCalledTimes(1);
  });
});
