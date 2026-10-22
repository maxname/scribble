import { describe, expect, it, vi } from "vitest";
import { StoreError } from "../db/errors.ts";
import { buildProjectFile } from "../export.ts";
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

function setup(importProject: ApiStore["importProject"]) {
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
  });
  return (body: Uint8Array = FILE) =>
    app.request("/api/projects/import", {
      method: "POST",
      headers: { Authorization: "Bearer good", "Content-Type": "application/zip" },
      body: body as Uint8Array<ArrayBuffer>,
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

  it("runs two imports at a time and turns the next one away", async () => {
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const importProject = vi.fn(async () => {
      await held;
      return RESULT;
    });
    const post = setup(importProject);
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
});
