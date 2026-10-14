import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import type { StoredExport } from "../export.ts";
import { nodesState } from "../page-doc.ts";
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

function setup(loadExport: ApiStore["loadExport"]) {
  const store = {
    upsertUser: async () => {},
    getProjectRole: async () => "viewer",
    loadExport: vi.fn(loadExport),
  } as unknown as ApiStore & { loadExport: ReturnType<typeof vi.fn> };
  const app = createApp({
    verifyToken: async () => ({ id: "alice", name: "alice", email: "alice@scribble.test" }),
    store,
    notifier: { closeDocuments: vi.fn() },
    corsOrigins: [],
  });
  const get = (query = "") =>
    app.request(`/api/projects/${PID}/export${query}`, {
      headers: { Authorization: "Bearer good" },
    });
  return { get, store };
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

  it("runs two exports at a time and turns the next one away", async () => {
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { get, store } = setup(async () => {
      await held;
      return stored();
    });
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
    const { get: missing } = setup(async () => null);
    expect((await missing()).status).toBe(404);
    expect((await missing()).status).toBe(404);
    const next = await get();
    expect(next.status).toBe(200);
  });
});
