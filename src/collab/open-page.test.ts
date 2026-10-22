import { BUDGET_UNAVAILABLE } from "@shared/collab-limits";
import { META, PAGE_SCHEMA, SCHEMA_KEY } from "@shared/page-schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as Y from "yjs";
import { NEWER_PAGE } from "./newer-page";
import { openPageDoc } from "./open-page";

type Close = { event: { code: number } };
interface Options {
  document: Y.Doc;
  onSynced(): void;
  onDisconnect(data: Close): void;
  onClose(data: Close): void;
}
interface Socket {
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

// The providers made, with the options they were given; none ever reaches a
// server: a test syncs one by calling its `onSynced`.
const providers = vi.hoisted(
  () =>
    [] as {
      options: Options;
      destroy: ReturnType<typeof vi.fn>;
      hasUnsyncedChanges: boolean;
      configuration: { websocketProvider: Socket };
    }[],
);

vi.mock("@hocuspocus/provider", () => ({
  HocuspocusProvider: class {
    readonly options: Options;
    readonly destroy = vi.fn();
    readonly configuration = { websocketProvider: { connect: vi.fn(), disconnect: vi.fn() } };
    hasUnsyncedChanges = false;
    constructor(options: Options) {
      this.options = options;
      providers.push(this);
    }
    on() {}
    off() {}
  },
}));

afterEach(() => {
  providers.length = 0;
  vi.useRealTimers();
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

  // The agent's background writes, the diagram import's new page, the PNG
  // archive: none of them on a page this tab may misread.
  it("refuses a page saved by a newer scribble", async () => {
    const opening = openPageDoc("p1", () => "token");
    const provider = providers[0];
    if (!provider) throw new Error("no provider");
    provider.options.document.getMap(META).set(SCHEMA_KEY, PAGE_SCHEMA + 1);
    provider.options.onSynced();
    await expect(opening).rejects.toThrow(NEWER_PAGE);
    expect(provider.destroy).toHaveBeenCalledOnce();
  });

  it("opens a page at this tab's schema", async () => {
    const opening = openPageDoc("p1", () => "token");
    const provider = providers[0];
    if (!provider) throw new Error("no provider");
    provider.options.document.getMap(META).set(SCHEMA_KEY, PAGE_SCHEMA);
    provider.options.onSynced();
    const page = await opening;
    expect(page.doc).toBe(provider.options.document);
    page.close();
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

  // The server could not check the size of what was written (its replicas'
  // shared budget does not answer): not a refusal — the page is kept, the
  // socket connects again later, and a flush that runs out of time says why.
  it("keeps the page when the server cannot check its size, connecting again later", async () => {
    vi.useFakeTimers();
    const opening = openPageDoc("p1", () => "token");
    const provider = providers[0];
    if (!provider) throw new Error("no provider");
    provider.options.onSynced();
    const page = await opening;
    provider.hasUnsyncedChanges = true;
    const failed = expect(page.flush()).rejects.toThrow("не может проверить её размер");
    const close = { event: { code: BUDGET_UNAVAILABLE.code } };
    provider.options.onDisconnect(close);
    provider.options.onClose(close);
    const socket = provider.configuration.websocketProvider;
    expect(socket.disconnect).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2000);
    expect(socket.connect).toHaveBeenCalledOnce();
    expect(provider.destroy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20_000);
    await failed;
    page.close();
  });
});
