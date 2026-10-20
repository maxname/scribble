import { randomBytes } from "node:crypto";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { PAGE_SCHEMA } from "../shared/page-schema.ts";
import type { RawNode } from "../shared/preview.ts";
import {
  pageFileSchema,
  projectFileName,
  projectManifestSchema,
  readProjectArchive,
  summarizeProjectFile,
} from "../shared/project-file.ts";
import {
  buildProjectFile,
  EXPORT_FILE_SLACK,
  type ExportJob,
  type ExportSource,
  exportBytes,
  exportLimits,
  joinChunks,
  packProjectFile,
} from "./export.ts";
import { nodesState, stateNodes } from "./page-doc.ts";
import { memoryExport, type StoredProject } from "./testing.ts";
import { DEFAULT_WORKERS, liveWorkers, runWorker, slots, WorkerCancelled } from "./worker.ts";

const MB = 1024 * 1024;

// The default limits: what the tests below read and write fits well within.
const roomy = exportLimits(DEFAULT_WORKERS.maxExportMb);

describe("buildProjectFile", () => {
  it("writes a manifest, page files and icons that read back", () => {
    const zip = buildProjectFile(
      {
        name: "Q4 roadmap",
        pages: [
          {
            name: "Page 1",
            nodes: [
              { id: "f", type: "frame", x: 0, y: 0, width: 100, height: 100 },
              { id: "a", type: "rect", x: 0, y: 0, width: 10, height: 10, icons: ["i1", "gone"] },
            ],
          },
          { name: "Empty", nodes: [] },
        ],
        assets: [
          { id: "i1", name: "pg.svg", mime: "image/svg+xml", data: new Uint8Array([60, 115]) },
        ],
        presets: [{ name: "Service", style: { fillColor: "#e6eefb" } }],
        colors: ["#1e3a6e80"],
      },
      new Date("2026-10-08T12:00:00Z"),
    );
    const files = unzipSync(zip);
    const manifest = projectManifestSchema.parse(
      JSON.parse(strFromU8(files["manifest.json"] as Uint8Array)),
    );
    expect(manifest.pages.map((page) => page.name)).toEqual(["Page 1", "Empty"]);
    expect(files["icons/i1.svg"]).toEqual(new Uint8Array([60, 115]));
    const pages = manifest.pages.map((page) =>
      pageFileSchema.parse(JSON.parse(strFromU8(files[page.file] as Uint8Array))),
    );
    expect(summarizeProjectFile(manifest, pages)).toEqual({
      name: "Q4 roadmap",
      pages: 2,
      frames: 1,
      icons: 1,
      missingIcons: 1,
    });
    // The import's own reader takes it too.
    expect(readProjectArchive(zip).pages[0]?.nodes).toHaveLength(2);
  });

  it("names the file after the project", () => {
    expect(projectFileName("Q4 roadmap")).toBe("q4-roadmap.scribble");
    expect(projectFileName("ИАС ПД / схема")).toBe("иас-пд-схема.scribble");
    expect(projectFileName("!!!")).toBe("project.scribble");
  });
});

// A project as the database holds it: pages as their stored documents.
function storedProject(nodes: RawNode[] | Uint8Array): StoredProject {
  return {
    name: "Q4 roadmap",
    pages: [
      {
        id: "page-one",
        name: "Page 1",
        state: nodes instanceof Uint8Array ? nodes.slice() : nodesState(nodes),
      },
      { id: "page-two", name: "Empty", state: null },
    ],
    assets: [
      { id: "i1", name: "pg.svg", mime: "image/svg+xml", data: new Uint8Array([60, 115]) },
      { id: "i2", name: "x.png", mime: "image/png", data: new Uint8Array([137, 80, 78, 71]) },
    ],
    presets: [{ name: "Service", style: { fillColor: "#e6eefb" } }],
    colors: ["#1e3a6e80"],
  };
}

// What the export wrote before it read the project a piece at a time: the
// pages decoded, then the synchronous build.
function previousFile(stored: StoredProject, now: Date): Uint8Array {
  return buildProjectFile(
    {
      ...stored,
      pages: stored.pages.map((page) => ({
        id: page.id,
        name: page.name,
        nodes: page.state ? stateNodes(page.state) : [],
      })),
    },
    now,
  );
}

const NODES: RawNode[] = [
  { id: "f", type: "frame", x: 0, y: 0, width: 400, height: 300, text: "PROD" },
  { id: "a", type: "rect", x: 16, y: 16, width: 96, height: 48, parent: "f", icons: ["i1"] },
  { id: "l", type: "line", x1: 0, y1: 0, x2: 64, y2: 64, points: [{ x: 32, y: 0 }] },
];

// A page document of ~9 MB of page JSON, like the audit's measurement
// (encoded once: that takes a while).
let big: Uint8Array | undefined;
function bigPage(): Uint8Array {
  big ??= nodesState(
    Array.from({ length: 6000 }, (_, i) => ({
      id: `n${i}`,
      type: "rect",
      x: (i % 100) * 160,
      y: Math.floor(i / 100) * 96,
      width: 128,
      height: 64,
      text: `Сервис ${i} — обработка заказов и платежей. `.repeat(16),
      strokeColor: "ink",
      fillColor: "paper",
      fontSize: 14,
    })),
  );
  return big;
}

const pack = async (
  stored: StoredProject,
  options: Partial<Parameters<typeof packProjectFile>[2]> = {},
) => {
  const { plan, source } = memoryExport(stored);
  return joinChunks(await packProjectFile(plan, source, { limits: roomy, ...options }));
};

describe("packProjectFile", () => {
  const now = new Date("2026-10-08T12:00:00Z");

  it("packs off the main thread the same files as before", async () => {
    const stored = storedProject(NODES);
    const expected = unzipSync(previousFile(stored, now));
    const packed = unzipSync(await pack(stored, { now }));
    expect(Object.keys(packed).sort()).toEqual(Object.keys(expected).sort());
    expect(packed).toEqual(expected);
    // A page file is the very text JSON.stringify writes (version 2: with
    // the page schema).
    expect(strFromU8(packed["pages/1.json"] as Uint8Array)).toBe(
      JSON.stringify({
        schema: PAGE_SCHEMA,
        nodes: stateNodes(stored.pages[0]?.state as Uint8Array),
      }),
    );
    expect(JSON.parse(strFromU8(packed["pages/1.json"] as Uint8Array))).toEqual({
      schema: PAGE_SCHEMA,
      nodes: NODES,
    });
  });

  it("reads a big page in slices and the icons in batches, each handed over once the last is dealt with", async () => {
    const stored = storedProject(bigPage());
    const { plan, source, reads } = memoryExport(stored, 256 * 1024);
    // At most one read at a time, none before the worker took the last.
    let reading = 0;
    let most = 0;
    const page = source.page;
    source.page = (id, room, each) =>
      page(id, room, async (slice, size) => {
        most = Math.max(most, ++reading);
        await each(slice, size);
        reading--;
      });
    const chunks = await packProjectFile(plan, source, { now, limits: roomy });
    expect(reads.slices).toBe(Math.ceil((stored.pages[0]?.state?.length ?? 0) / (256 * 1024)));
    expect(reads.assetBatches).toBe(1);
    expect(most).toBe(1);
    // The file comes back in pieces of about a megabyte.
    expect(chunks.length).toBeGreaterThan(1);
    expect(Math.max(...chunks.map((chunk) => chunk.length))).toBeLessThan(2 * 1024 * 1024);
    const packed = unzipSync(joinChunks(chunks));
    const expected = unzipSync(previousFile(stored, now));
    expect(Object.keys(packed).sort()).toEqual(Object.keys(expected).sort());
    for (const [name, bytes] of Object.entries(expected)) {
      expect(Buffer.from(packed[name] as Uint8Array).equals(bytes), name).toBe(true);
    }
  }, 60_000);

  it("leaves out icons deleted since the export was planned", async () => {
    const stored = storedProject(NODES);
    const { plan, source } = memoryExport(stored);
    stored.assets = stored.assets.filter((asset) => asset.id !== "i1");
    const files = unzipSync(
      joinChunks(await packProjectFile(plan, source, { now, limits: roomy })),
    );
    expect(Object.keys(files).filter((name) => name.startsWith("icons/"))).toEqual([
      "icons/i2.png",
    ]);
    const manifest = projectManifestSchema.parse(
      JSON.parse(strFromU8(files["manifest.json"] as Uint8Array)),
    );
    expect(manifest.assets.map((asset) => asset.id)).toEqual(["i2"]);
  });

  it("does not block the event loop while it packs a large project", async () => {
    const stored = storedProject(bigPage());
    const json = JSON.stringify({
      schema: PAGE_SCHEMA,
      nodes: stateNodes(stored.pages[0]?.state as Uint8Array),
    });
    expect(Buffer.byteLength(json)).toBeGreaterThan(8_000_000);

    // The synchronous build of the same project, for scale.
    const started = performance.now();
    previousFile(stored, now);
    const blocking = performance.now() - started;

    const delay = monitorEventLoopDelay({ resolution: 1 });
    delay.enable();
    const packed = await pack(stored, { now });
    delay.disable();
    const worst = delay.max / 1e6;
    expect(unzipSync(packed)["pages/1.json"]?.length).toBe(Buffer.byteLength(json));
    // Generous: measured 116–142 ms synchronously, 2–8 ms at worst here.
    expect(worst).toBeLessThan(Math.max(40, blocking / 3));
  }, 60_000);

  it("gives up on an export that takes too long or too much memory", async () => {
    await expect(pack(storedProject(NODES), { now, timeoutMs: 1 })).rejects.toMatchObject({
      limit: "time",
    });
    await expect(pack(storedProject(bigPage()), { now, heapMb: 16 })).rejects.toMatchObject({
      limit: "memory",
    });
    expect(liveWorkers()).toBe(0);
  }, 60_000);

  it("ends the worker and reads nothing more once the request is gone", async () => {
    const stored = storedProject(bigPage());
    const { plan, source, reads } = memoryExport(stored, 64 * 1024);
    const abort = new AbortController();
    const read = vi.fn();
    const page = source.page;
    source.page = (id, room, each) =>
      page(id, room, async (slice, size) => {
        read();
        // Gone halfway through the page.
        if (read.mock.calls.length === 10) abort.abort();
        await each(slice, size);
      });
    await expect(
      packProjectFile(plan, source, { now, limits: roomy, signal: abort.signal }),
    ).rejects.toBeInstanceOf(WorkerCancelled);
    expect(liveWorkers()).toBe(0);
    expect(read).toHaveBeenCalledTimes(10);
    expect(reads.slices).toBe(10);
    expect(reads.assetBatches).toBe(0);
  }, 60_000);
});

// ~0.9 MB of page document: 800 blocks with 1000 characters each (the
// audit's probe has two of them, 1,815,228 bytes, against 1 MB).
let probe: Uint8Array | undefined;
function probePage(): Uint8Array {
  probe ??= nodesState(
    Array.from({ length: 800 }, (_, i) => ({
      id: `n${i}`,
      type: "rect",
      x: (i % 40) * 160,
      y: Math.floor(i / 40) * 96,
      width: 128,
      height: 64,
      text: `${i} ${"x".repeat(1000)}`,
    })),
  );
  return probe;
}

describe("packProjectFile's limits", () => {
  const now = new Date("2026-10-08T12:00:00Z");

  it("refuses pages that grew since the export was planned, before reading the one that does not fit", async () => {
    const grown = probePage();
    const stored: StoredProject = {
      name: "Q4 roadmap",
      pages: [
        { name: "A", state: nodesState([]) },
        { name: "B", state: nodesState([]) },
      ],
      assets: [],
      presets: [],
      colors: [],
    };
    const { plan, source, reads } = memoryExport(stored, 256 * 1024);
    // Saved again in between: the plan is well within 1 MB, what is read
    // is not.
    for (const page of stored.pages) page.state = grown;
    expect(exportBytes(plan)).toBeLessThan(1024);
    expect(2 * grown.length).toBeGreaterThan(MB);

    await expect(
      packProjectFile(plan, source, { now, limits: exportLimits(1) }),
    ).rejects.toMatchObject({
      name: "ExportLimitError",
      part: "read",
      limit: MB,
      // What it read and the page it refused.
      bytes: 2 * grown.length,
    });
    // The first page fit and was read; nothing of the second one.
    expect(reads.slices).toBe(Math.ceil(grown.length / (256 * 1024)));
    expect(reads.assetBatches).toBe(0);
    expect(liveWorkers()).toBe(0);
  });

  it("counts the icons as they are read, a batch past the limit neither read nor handed over", async () => {
    const page = nodesState(NODES);
    const stored: StoredProject = {
      name: "Q4 roadmap",
      pages: [{ name: "P", state: page }],
      assets: [{ id: "i1", name: "a.png", mime: "image/png", data: new Uint8Array(16) }],
      presets: [],
      colors: [],
    };
    const { plan, source, reads } = memoryExport(stored);
    // Planned as 16 bytes, 1 MB when read.
    const icon = stored.assets[0] as StoredProject["assets"][number];
    icon.data = new Uint8Array(MB);
    const limits = exportLimits(1);
    await expect(packProjectFile(plan, source, { now, limits })).rejects.toMatchObject({
      part: "read",
      limit: MB,
      bytes: page.length + MB,
    });
    expect(reads.assetBatches).toBe(0);

    // A source is held to what it hands over, not to what it says: icons
    // past the room it was given, a page bigger than it said or than the
    // room.
    const icons: ExportSource = {
      ...source,
      assets: async () => ({ bytes: 16, files: new Map([["i1", new Uint8Array(MB)]]) }),
    };
    await expect(packProjectFile(plan, icons, { now, limits })).rejects.toMatchObject({
      part: "read",
      bytes: page.length + MB,
    });
    const pages: ExportSource = {
      ...source,
      async page(_id, _room, each) {
        await each(new Uint8Array(2 * MB), 2 * MB);
        return 2 * MB;
      },
    };
    await expect(packProjectFile(plan, pages, { now, limits })).rejects.toMatchObject({
      part: "read",
      bytes: 2 * MB,
    });
    expect(liveWorkers()).toBe(0);
  });

  it("lets an export right at its limit through unchanged, with the file's own structure on top", async () => {
    // Icons that do not compress: the file is a little more than was read.
    const stored: StoredProject = {
      ...storedProject(NODES),
      assets: Array.from({ length: 4 }, (_, i) => ({
        id: `i${i}`,
        name: `i${i}.png`,
        mime: "image/png" as const,
        data: new Uint8Array(randomBytes(256 * 1024)),
      })),
    };
    const { plan, source } = memoryExport(stored);
    const read = exportBytes(plan);
    const limits = { read, file: read + EXPORT_FILE_SLACK };
    const file = joinChunks(await packProjectFile(plan, source, { now, limits }));
    expect(file.length).toBeGreaterThan(read);
    const packed = unzipSync(file);
    const expected = unzipSync(previousFile(stored, now));
    expect(Object.keys(packed).sort()).toEqual(Object.keys(expected).sort());
    for (const [name, bytes] of Object.entries(expected)) {
      expect(Buffer.from(packed[name] as Uint8Array).equals(bytes), name).toBe(true);
    }
    // A byte less to read is too little.
    await expect(
      packProjectFile(plan, source, { now, limits: { ...limits, read: read - 1 } }),
    ).rejects.toMatchObject({ part: "read", limit: read - 1, bytes: read });
    expect(liveWorkers()).toBe(0);
  });

  it("refuses a file that would pass its limit before this thread holds more of it", async () => {
    const stored = storedProject(probePage());
    const { plan, source } = memoryExport(stored);
    const limits = { read: exportBytes(plan), file: 1024 };
    await expect(packProjectFile(plan, source, { now, limits })).rejects.toMatchObject({
      name: "ExportLimitError",
      part: "file",
      limit: 1024,
    });
    expect(liveWorkers()).toBe(0);
  });
});

describe("export-worker", () => {
  const script = new URL("./export-worker.ts", import.meta.url);
  const job = (limits: ExportJob["limits"]): ExportJob => ({
    name: "Q4 roadmap",
    presets: [],
    colors: [],
    now: "2026-10-08T12:00:00Z",
    limits,
  });
  // What the worker answers to `part`, handed to it alone.
  const answer = (limits: ExportJob["limits"], part: unknown) =>
    runWorker(script, job(limits), [], { timeoutMs: 10_000, heapMb: 64 }, async (channel) => {
      channel.post(part);
      for (;;) {
        const reply = (await channel.next()) as object;
        if (!("chunk" in reply)) return reply;
      }
    });

  it("holds what it is handed to its own limits, before it makes room for it", async () => {
    // A page document bigger than it may read: refused before the buffer
    // for the whole of it is made.
    expect(
      await answer({ read: 1000, file: MB }, { slice: new Uint8Array(10), size: 64 * MB }),
    ).toEqual({ refused: { part: "read", limit: 1000, bytes: 64 * MB } });
    expect(
      await answer(
        { read: 1000, file: MB },
        { assets: [{ id: "i", name: "i.png", mime: "image/png", data: new Uint8Array(2000) }] },
      ),
    ).toEqual({ refused: { part: "read", limit: 1000, bytes: 2000 } });
    // Within them: dealt with.
    expect(
      await answer({ read: 2000, file: MB }, { slice: new Uint8Array(10), size: 2000 }),
    ).toEqual({ ready: true });
    // The file it writes, before it is handed back.
    const page = nodesState(NODES);
    const written = await runWorker(
      script,
      job({ read: MB, file: 100 }),
      [],
      { timeoutMs: 10_000, heapMb: 64 },
      async (channel) => {
        channel.post({ slice: page, size: page.length });
        await channel.next();
        channel.post({ page: "P" });
        const replies: object[] = [];
        for (;;) {
          const reply = (await channel.next()) as object;
          replies.push(reply);
          if (!("chunk" in reply)) return replies;
        }
      },
    );
    expect(written).toEqual([{ refused: { part: "file", limit: 100, bytes: expect.any(Number) } }]);
    expect(liveWorkers()).toBe(0);
  });
});

describe("slots", () => {
  it("lets a few jobs run at once and frees a place once", () => {
    const claim = slots(2);
    const held = [claim(), claim()];
    expect(held.every((release) => release !== null)).toBe(true);
    expect(claim()).toBeNull();
    held[0]?.();
    held[0]?.();
    const next = claim();
    expect(next).not.toBeNull();
    expect(claim()).toBeNull();
    for (const release of [...held, next]) release?.();
  });
});
