import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { PAGE_SCHEMA } from "../../shared/page-schema.ts";
import type { ExportOptions } from "../db/export.ts";
import { buildProjectFile, type ExportSource } from "../export.ts";
import { nodesState } from "../page-doc.ts";
import { memoryExport, type StoredProject } from "../testing.ts";
import { DEFAULT_WORKERS, liveWorkers, type WorkerConfig } from "../worker.ts";
import { createApp } from "./app.ts";
import type { ApiStore } from "./store.ts";

const PID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const PAGE = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const MB = 1024 * 1024;

const stored = (): StoredProject => ({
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

// A store that holds `load(options)` (null: no such project or page) and
// reads its pages once `gate` (if any) opens.
// `planned`: called once the export is planned, before anything is read.
function setup(
  load: (options: ExportOptions) => StoredProject | null,
  workers?: WorkerConfig,
  {
    gate,
    importProject,
    planned,
  }: {
    gate?: Promise<void>;
    importProject?: ApiStore["importProject"];
    planned?: () => void;
  } = {},
) {
  const sources = new Map<string, ExportSource>();
  // Pages and icons asked for, and the slices of page documents read.
  const reads = vi.fn();
  const slices = vi.fn();
  const store = {
    upsertUser: async () => {},
    getProjectRole: async () => "viewer",
    planExport: vi.fn(async (_projectId: string, options: ExportOptions) => {
      const project = load(options);
      if (!project) return null;
      const { plan, source } = memoryExport(project);
      for (const { id } of [...plan.pages, ...plan.assets]) sources.set(id, source);
      planned?.();
      return plan;
    }),
    exportSource: (): ExportSource => ({
      async page(id, room, each) {
        await gate;
        reads(id);
        const source = sources.get(id);
        if (!source) return 0;
        return source.page(id, room, (slice, size) => {
          slices(id);
          return each(slice, size);
        });
      },
      async assets(ids, room) {
        reads(...ids);
        return (
          (await sources.get(ids[0] ?? "")?.assets(ids, room)) ?? { bytes: 0, files: new Map() }
        );
      },
    }),
    importProject:
      importProject ??
      (async () => {
        throw new Error("not expected");
      }),
  } as unknown as ApiStore & { planExport: ReturnType<typeof vi.fn> };
  const app = createApp({
    verifyToken: async () => ({ id: "alice", name: "alice", email: "alice@scribble.test" }),
    store,
    notifier: { closeDocuments: vi.fn() },
    corsOrigins: [],
    ...(workers && { workers }),
  });
  const get = (query = "", signal?: AbortSignal, method = "GET") =>
    app.request(`/api/projects/${PID}/export${query}`, {
      method,
      headers: { Authorization: "Bearer good" },
      ...(signal && { signal }),
    });
  const post = (body: Uint8Array) =>
    app.request("/api/projects/import", {
      method: "POST",
      headers: { Authorization: "Bearer good", "Content-Type": "application/zip" },
      body: body as Uint8Array<ArrayBuffer>,
    });
  return { get, post, store, reads, slices };
}

function opened() {
  let open = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { gate, open };
}

async function errorOf(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error;
}

describe("GET /api/projects/:pid/export", () => {
  it("sends the .scribble file named after the project, with the options passed on", async () => {
    const { get, store } = setup(() => stored());
    const response = await get(`?page=${PAGE}&icons=0&styles=0`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="project.scribble"; filename*=UTF-8''q4-roadmap.scribble`,
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(store.planExport).toHaveBeenCalledWith(PID, {
      pageId: PAGE,
      icons: false,
      styles: false,
    });
    const body = new Uint8Array(await response.arrayBuffer());
    expect(Number(response.headers.get("content-length"))).toBe(body.length);
    const files = unzipSync(body);
    expect(JSON.parse(strFromU8(files["pages/1.json"] as Uint8Array))).toEqual({
      schema: PAGE_SCHEMA,
      nodes: [{ id: "a", type: "rect", x: 0, y: 0, width: 16, height: 16 }],
    });
  });

  it("refuses an export that would read more than MAX_EXPORT_MB, before reading any of it", async () => {
    // 2 MB of pages and icons against a 1 MB budget.
    const { get, reads } = setup(
      () => ({
        ...stored(),
        pages: [{ name: "P", state: new Uint8Array(1.5 * MB) }],
        assets: [{ id: "i", name: "i.png", mime: "image/png", data: new Uint8Array(0.5 * MB) }],
      }),
      { ...DEFAULT_WORKERS, maxExportMb: 1 },
    );
    const response = await get();
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "export_limit",
      details: { limit: MB, bytes: 2 * MB },
    });
    expect(reads).not.toHaveBeenCalled();
    expect(liveWorkers()).toBe(0);
  });

  it("refuses an export whose pages grew past MAX_EXPORT_MB after it was planned, ending its worker and freeing its place", async () => {
    // The audit's probe: planned as two near-empty pages, ~1.8 MB when read,
    // against 1 MB. Before, the file was built and sent (200).
    const grown = nodesState(
      Array.from({ length: 800 }, (_, i) => ({
        id: `n${i}`,
        type: "rect",
        x: 0,
        y: 0,
        width: 16,
        height: 16,
        text: `${i} ${"x".repeat(1000)}`,
      })),
    );
    let project: StoredProject = {
      ...stored(),
      pages: [
        { name: "A", state: nodesState([]) },
        { name: "B", state: nodesState([]) },
      ],
    };
    let grow = true;
    const { get, slices } = setup(
      () => project,
      { ...DEFAULT_WORKERS, maxExportMb: 1 },
      {
        // Saved again in between.
        planned: () => {
          if (grow) for (const page of project.pages) page.state = grown;
        },
      },
    );
    const response = await get();
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "export_limit",
      details: { limit: MB, bytes: 2 * grown.length },
    });
    // The first page fit and was read (one slice); nothing of the second.
    expect(slices).toHaveBeenCalledTimes(1);
    expect(liveWorkers()).toBe(0);
    // Its place is free again.
    grow = false;
    project = stored();
    const next = await get();
    expect(next.status).toBe(200);
    await next.arrayBuffer();
  });

  it("runs as many exports at a time as configured, each keeping its place until its file is sent", async () => {
    const { gate, open } = opened();
    let found = true;
    const { get, reads } = setup(() => (found ? stored() : null), {
      ...DEFAULT_WORKERS,
      maxConcurrent: 2,
    });
    // Held until the gate opens.
    const held = setup(() => stored(), { ...DEFAULT_WORKERS, maxConcurrent: 2 }, { gate });
    const first = held.get();
    const second = held.get();
    await vi.waitFor(() => expect(liveWorkers()).toBe(2));
    const third = await held.get();
    expect(third.status).toBe(429);
    expect((await errorOf(third)).code).toBe("busy");

    open();
    const [a, b] = [await first, await second];
    expect([a.status, b.status]).toEqual([200, 200]);
    // Built, not sent yet: both places are still taken.
    expect((await errorOf(await held.get())).code).toBe("busy");
    await a.arrayBuffer();
    await b.arrayBuffer();
    const next = await held.get();
    expect(next.status).toBe(200);
    await next.arrayBuffer();

    // Ones that find nothing take no place.
    found = false;
    expect((await get()).status).toBe(404);
    expect(reads).not.toHaveBeenCalled();
  });

  it("frees its place when the client goes away while the file is sent", async () => {
    const { get } = setup(() => stored());
    const abort = new AbortController();
    const sending = await get("", abort.signal);
    expect(sending.status).toBe(200);
    expect((await errorOf(await get())).code).toBe("busy");
    abort.abort("Client connection prematurely closed.");
    const next = await get();
    expect(next.status).toBe(200);
    // A download dropped halfway frees it too.
    await next.body?.cancel();
    const last = await get();
    expect(last.status).toBe(200);
    await last.arrayBuffer();
  });

  it("answers HEAD without building the file (its body would never be read)", async () => {
    const { get, reads } = setup(() => stored());
    const head = await get("", undefined, "HEAD");
    expect(head.status).toBe(200);
    expect(reads).not.toHaveBeenCalled();
    expect(liveWorkers()).toBe(0);
    const next = await get();
    expect(next.status).toBe(200);
    await next.arrayBuffer();
  });

  it("shares one place with imports by default", async () => {
    const { gate, open } = opened();
    const { get, post } = setup(() => stored(), undefined, { gate });
    const first = get();
    await vi.waitFor(() => expect(liveWorkers()).toBe(1));
    // Neither another export nor an import while it runs.
    expect((await errorOf(await get())).code).toBe("busy");
    const file = buildProjectFile({ ...stored(), pages: [{ name: "P", nodes: [] }] });
    const refused = await post(file);
    expect(refused.status).toBe(429);
    expect((await errorOf(refused)).code).toBe("busy");
    open();
    const done = await first;
    expect(done.status).toBe(200);
    await done.arrayBuffer();
    const next = await get();
    expect(next.status).toBe(200);
    await next.arrayBuffer();
  });

  it("builds the file in a worker with the configured heap, a project that needs more is too large", async () => {
    // ~10 MB of nodes do not fit in a 16 MB heap.
    const nodes = Array.from({ length: 20_000 }, (_, i) => ({
      id: `n${i}`,
      type: "rect",
      text: "x".repeat(500),
    }));
    const { get } = setup(
      () => ({ ...stored(), pages: [{ name: "P", state: nodesState(nodes) }] }),
      {
        ...DEFAULT_WORKERS,
        heapMb: 16,
      },
    );
    const response = await get();
    expect(response.status).toBe(503);
    expect((await errorOf(response)).code).toBe("export_too_large");
    // Its place is free again.
    const next = await get();
    expect(next.status).toBe(503);
    expect(liveWorkers()).toBe(0);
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
    const { get } = setup(() =>
      ++calls === 1 ? { ...stored(), pages: [{ name: "P", state: big }] } : stored(),
    );
    const abort = new AbortController();
    const first = get("", abort.signal);
    await vi.waitFor(() => expect(liveWorkers()).toBe(1), { interval: 1 });
    abort.abort("Client connection prematurely closed.");
    const response = await first;
    expect(liveWorkers()).toBe(0);
    expect((await errorOf(response)).code).toBe("cancelled");
    // The next export is let in straight away.
    const next = await get();
    expect(next.status).toBe(200);
    await next.arrayBuffer();
  }, 60_000);
});
