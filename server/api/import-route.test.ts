import { describe, expect, it, vi } from "vitest";
import { StoreError } from "../db/errors.ts";
import { buildProjectFile } from "../export.ts";
import { DEFAULT_WORKERS, liveWorkers, type WorkerConfig } from "../worker.ts";
import { createApp } from "./app.ts";
import type { ApiStore } from "./store.ts";

const PID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";

const FILE = buildProjectFile({
  name: "Q4",
  pages: [{ name: "P", nodes: [] }],
  assets: [],
  presets: [],
  colors: [],
});

function setup(importProject: ApiStore["importProject"], workers?: WorkerConfig) {
  const store = {
    upsertUser: async () => {},
    importProject,
    getProject: async () => ({ id: PID, name: "Q4" }),
  } as unknown as ApiStore;
  const app = createApp({
    verifyToken: async () => ({ id: "alice", name: "alice", email: "alice@scribble.test" }),
    store,
    notifier: { closeDocuments: vi.fn() },
    corsOrigins: [],
    ...(workers && { workers }),
  });
  return (body: Uint8Array = FILE, signal?: AbortSignal) =>
    app.request("/api/projects/import", {
      method: "POST",
      headers: { Authorization: "Bearer good", "Content-Type": "application/zip" },
      body: body as Uint8Array<ArrayBuffer>,
      ...(signal && { signal }),
    });
}

const RESULT = { projectId: PID, pages: 1, frames: 0, icons: 0, iconsReplaced: 0 };

async function errorOf(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

describe("POST /api/projects/import", () => {
  it("streams the import of a good file", async () => {
    const post = setup(async () => RESULT);
    const response = await post();
    expect(response.status).toBe(200);
    const lines = (await response.text()).trim().split("\n");
    expect(JSON.parse(lines.at(-1) ?? "")).toMatchObject({ done: true, projectId: PID });
  });

  it("ends the stream with the reason when a page is too large to store", async () => {
    const post = setup(async () => {
      throw new StoreError("unpacked_too_large", "page 1 is larger than 32 MB");
    });
    const lines = (await (await post()).text()).trim().split("\n");
    expect(JSON.parse(lines.at(-1) ?? "")).toEqual({
      error: { code: "unpacked_too_large", message: "page 1 is larger than 32 MB" },
    });
  });

  it("ends the stream with the limit when the user owns as many projects as they may", async () => {
    const post = setup(async () => {
      throw new StoreError("project_limit", "a user can own at most 3 projects", { limit: 3 });
    });
    const lines = (await (await post()).text()).trim().split("\n");
    expect(JSON.parse(lines.at(-1) ?? "")).toEqual({
      error: {
        code: "project_limit",
        message: "a user can own at most 3 projects",
        details: { limit: 3 },
      },
    });
  });

  it("refuses broken and oversized files before streaming", async () => {
    const post = setup(async () => RESULT);
    const broken = await post(new Uint8Array([1, 2, 3]));
    expect(broken.status).toBe(400);
    expect(await errorOf(broken)).toBe("bad_file");

    const huge = FILE.slice();
    const view = new DataView(huge.buffer);
    let end = huge.length - 22;
    while (view.getUint32(end, true) !== 0x06054b50) end--;
    // The first central directory record (the page) claims 1 GiB.
    view.setUint32(view.getUint32(end + 16, true) + 24, 1024 ** 3, true);
    const tooLarge = await post(huge);
    expect(tooLarge.status).toBe(413);
    expect(await errorOf(tooLarge)).toBe("unpacked_too_large");
  });

  it("runs as many imports at a time as configured and turns the next one away", async () => {
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const importProject = vi.fn(async () => {
      await held;
      return RESULT;
    });
    const post = setup(importProject, { ...DEFAULT_WORKERS, maxConcurrent: 2 });
    const first = await post();
    const second = await post();
    expect([first.status, second.status]).toEqual([200, 200]);
    await vi.waitFor(() => expect(importProject).toHaveBeenCalledTimes(2));

    const third = await post();
    expect(third.status).toBe(429);
    expect(await errorOf(third)).toBe("busy");

    finish();
    await Promise.all([first.text(), second.text()]);
    // Finished ones and refused files leave their place free.
    expect((await post(new Uint8Array([1, 2, 3]))).status).toBe(400);
    expect((await post(new Uint8Array([1, 2, 3]))).status).toBe(400);
    const next = await post();
    expect(next.status).toBe(200);
    await next.text();
  });

  it("runs one at a time by default", async () => {
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const post = setup(async () => {
      await held;
      return RESULT;
    });
    const first = await post();
    expect(first.status).toBe(200);
    expect(await errorOf(await post())).toBe("busy");
    finish();
    await first.text();
    const next = await post();
    expect(next.status).toBe(200);
    await next.text();
  });

  it("unpacks in a worker with the configured heap, a file that needs more is too large", async () => {
    // ~25 MB of nodes (under the 32 MB page limit) do not fit in a 32 MB
    // heap; a small file does, with room for the worker's own start (16 MB
    // was too tight on CI's Node).
    const big = buildProjectFile({
      name: "Q4",
      pages: [
        {
          name: "P",
          nodes: Array.from({ length: 50_000 }, (_, i) => ({ id: `n${i}`, text: "x".repeat(500) })),
        },
      ],
      assets: [],
      presets: [],
      colors: [],
    });
    const post = setup(async () => RESULT, { ...DEFAULT_WORKERS, heapMb: 32 });
    const response = await post(big);
    expect(response.status).toBe(413);
    expect(await errorOf(response)).toBe("unpacked_too_large");
    // Its place is free again.
    expect((await post(FILE)).status).toBe(200);
  }, 60_000);

  it("ends the worker and frees its place at once when the client goes away during the unpacking", async () => {
    const big = buildProjectFile({
      name: "Q4",
      pages: [
        {
          name: "P",
          nodes: Array.from({ length: 20_000 }, (_, i) => ({ id: `n${i}`, text: "x".repeat(500) })),
        },
      ],
      assets: [],
      presets: [],
      colors: [],
    });
    const importProject = vi.fn(async () => RESULT);
    // One place, as by default.
    const post = setup(importProject);
    const abort = new AbortController();
    const first = post(big, abort.signal);
    await vi.waitFor(() => expect(liveWorkers()).toBe(1), { interval: 1 });
    abort.abort("Client connection prematurely closed.");
    const response = await first;
    // The worker is gone by the time the request ends; nothing was imported.
    expect(liveWorkers()).toBe(0);
    expect(await errorOf(response)).toBe("cancelled");
    expect(importProject).not.toHaveBeenCalled();
    // The next import is let in straight away.
    const next = await post();
    expect(next.status).toBe(200);
    await next.text();
    expect(importProject).toHaveBeenCalledTimes(1);
  }, 60_000);
});
