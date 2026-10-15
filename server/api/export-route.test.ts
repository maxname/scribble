import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { buildProjectFile, type StoredExport } from "../export.ts";
import { nodesState } from "../page-doc.ts";
import { liveWorkers, type WorkerConfig } from "../worker.ts";
import { createApp } from "./app.ts";
import type { ApiStore } from "./store.ts";

const PID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const PAGE = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

const stored = (): StoredExport => ({
  name: "Q4 roadmap",
  pages: [
    {
      name: "P",
      state: nodesState([{ id: "a", type: "rect", x: 0, y: 0, width: 16, height: 16 }]),
    },
  ],
  assets: [],
  presets: [],
  colors: [],
});

function setup(
  loadExport: ApiStore["loadExport"],
  workers?: WorkerConfig,
  importProject: ApiStore["importProject"] = async () => {
    throw new Error("not expected");
  },
) {
  const store = {
    upsertUser: async () => {},
    getProjectRole: async () => "viewer",
    loadExport: vi.fn(loadExport),
    importProject,
  } as unknown as ApiStore & { loadExport: ReturnType<typeof vi.fn> };
  const app = createApp({
    verifyToken: async () => ({ id: "alice", name: "alice", email: "alice@scribble.test" }),
    store,
    notifier: { closeDocuments: vi.fn() },
    corsOrigins: [],
    ...(workers && { workers }),
  });
  const get = (query = "", signal?: AbortSignal) =>
    app.request(`/api/projects/${PID}/export${query}`, {
      headers: { Authorization: "Bearer good" },
      ...(signal && { signal }),
    });
  const post = (body: Uint8Array) =>
    app.request("/api/projects/import", {
      method: "POST",
      headers: { Authorization: "Bearer good", "Content-Type": "application/zip" },
      body: body as Uint8Array<ArrayBuffer>,
    });
  return { get, post, store };
}

async function errorOf(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

describe("GET /api/projects/:pid/export", () => {
  it("sends the .scribble file named after the project, with the options passed on", async () => {
    const { get, store } = setup(async () => stored());
    const response = await get(`?page=${PAGE}&icons=0&styles=0`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="project.scribble"; filename*=UTF-8''q4-roadmap.scribble`,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(store.loadExport).toHaveBeenCalledWith(PID, {
      pageId: PAGE,
      icons: false,
      styles: false,
    });
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(JSON.parse(strFromU8(files["pages/1.json"] as Uint8Array))).toEqual({
      nodes: [{ id: "a", type: "rect", x: 0, y: 0, width: 16, height: 16 }],
    });
  });

  it("runs as many exports at a time as configured and turns the next one away", async () => {
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let found = true;
    const { get, store } = setup(
      async () => {
        await held;
        return found ? stored() : null;
      },
      { heapMb: 256, maxConcurrent: 2 },
    );
    const first = get();
    const second = get();
    await vi.waitFor(() => expect(store.loadExport).toHaveBeenCalledTimes(2));

    const third = await get();
    expect(third.status).toBe(429);
    expect(await errorOf(third)).toBe("busy");
    expect(store.loadExport).toHaveBeenCalledTimes(2);

    finish();
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    // Finished ones, and ones that found nothing, leave their place free.
    found = false;
    expect((await get()).status).toBe(404);
    expect((await get()).status).toBe(404);
    found = true;
    expect((await get()).status).toBe(200);
  });

  it("shares one place with imports by default", async () => {
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { get, post, store } = setup(async () => {
      await held;
      return stored();
    });
    const first = get();
    await vi.waitFor(() => expect(store.loadExport).toHaveBeenCalledTimes(1));
    // Neither another export nor an import while it runs.
    expect(await errorOf(await get())).toBe("busy");
    const file = buildProjectFile({ ...stored(), pages: [{ name: "P", nodes: [] }] });
    const refused = await post(file);
    expect(refused.status).toBe(429);
    expect(await errorOf(refused)).toBe("busy");
    finish();
    expect((await first).status).toBe(200);
    expect((await get()).status).toBe(200);
  });

  it("builds the file in a worker with the configured heap, a project that needs more is too large", async () => {
    // ~10 MB of nodes do not fit in a 16 MB heap.
    const nodes = Array.from({ length: 20_000 }, (_, i) => ({
      id: `n${i}`,
      type: "rect",
      text: "x".repeat(500),
    }));
    const { get } = setup(
      async () => ({ ...stored(), pages: [{ name: "P", state: nodesState(nodes) }] }),
      { heapMb: 16, maxConcurrent: 1 },
    );
    const response = await get();
    expect(response.status).toBe(503);
    expect(await errorOf(response)).toBe("export_too_large");
  }, 60_000);

  it("ends the worker and frees its place at once when the client goes away during the packing", async () => {
    const nodes = Array.from({ length: 20_000 }, (_, i) => ({
      id: `n${i}`,
      type: "rect",
      text: "x".repeat(500),
    }));
    const big = nodesState(nodes);
    let calls = 0;
    // One place, as by default.
    const { get } = setup(async () =>
      ++calls === 1 ? { ...stored(), pages: [{ name: "P", state: big }] } : stored(),
    );
    const abort = new AbortController();
    const first = get("", abort.signal);
    await vi.waitFor(() => expect(liveWorkers()).toBe(1), { interval: 1 });
    abort.abort("Client connection prematurely closed.");
    const response = await first;
    expect(liveWorkers()).toBe(0);
    expect(await errorOf(response)).toBe("cancelled");
    // The next export is let in straight away.
    const next = await get();
    expect(next.status).toBe(200);
    await next.arrayBuffer();
  }, 60_000);
});
