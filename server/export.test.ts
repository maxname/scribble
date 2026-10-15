import { monitorEventLoopDelay } from "node:perf_hooks";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import type { RawNode } from "../shared/preview.ts";
import {
  pageFileSchema,
  projectFileName,
  projectManifestSchema,
  readProjectArchive,
  summarizeProjectFile,
} from "../shared/project-file.ts";
import { buildProjectFile, joinChunks, packProjectFile } from "./export.ts";
import { nodesState, stateNodes } from "./page-doc.ts";
import { memoryExport, type StoredProject } from "./testing.ts";
import { liveWorkers, slots, WorkerCancelled } from "./worker.ts";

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
      { name: "Page 1", state: nodes instanceof Uint8Array ? nodes.slice() : nodesState(nodes) },
      { name: "Empty", state: null },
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

const pack = async (stored: StoredProject, options: Parameters<typeof packProjectFile>[2] = {}) => {
  const { plan, source } = memoryExport(stored);
  return joinChunks(await packProjectFile(plan, source, options));
};

describe("packProjectFile", () => {
  const now = new Date("2026-10-08T12:00:00Z");

  it("packs off the main thread the same files as before", async () => {
    const stored = storedProject(NODES);
    const expected = unzipSync(previousFile(stored, now));
    const packed = unzipSync(await pack(stored, { now }));
    expect(Object.keys(packed).sort()).toEqual(Object.keys(expected).sort());
    expect(packed).toEqual(expected);
    // A page file is the very text it always was.
    expect(strFromU8(packed["pages/1.json"] as Uint8Array)).toBe(
      JSON.stringify({ nodes: stateNodes(stored.pages[0]?.state as Uint8Array) }),
    );
    expect(JSON.parse(strFromU8(packed["pages/1.json"] as Uint8Array))).toEqual({ nodes: NODES });
  });

  it("reads a big page in slices and the icons in batches, each handed over once the last is dealt with", async () => {
    const stored = storedProject(bigPage());
    const { plan, source, reads } = memoryExport(stored, 256 * 1024);
    // At most one read at a time, none before the worker took the last.
    let reading = 0;
    let most = 0;
    const page = source.page;
    source.page = (id, each) =>
      page(id, async (slice, size) => {
        most = Math.max(most, ++reading);
        await each(slice, size);
        reading--;
      });
    const chunks = await packProjectFile(plan, source, { now });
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
    const files = unzipSync(joinChunks(await packProjectFile(plan, source, { now })));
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
    const json = JSON.stringify({ nodes: stateNodes(stored.pages[0]?.state as Uint8Array) });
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
    source.page = (id, each) =>
      page(id, async (slice, size) => {
        read();
        // Gone halfway through the page.
        if (read.mock.calls.length === 10) abort.abort();
        await each(slice, size);
      });
    await expect(
      packProjectFile(plan, source, { now, signal: abort.signal }),
    ).rejects.toBeInstanceOf(WorkerCancelled);
    expect(liveWorkers()).toBe(0);
    expect(read).toHaveBeenCalledTimes(10);
    expect(reads.slices).toBe(10);
    expect(reads.assetBatches).toBe(0);
  }, 60_000);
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
