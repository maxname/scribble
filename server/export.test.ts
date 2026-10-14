import { monitorEventLoopDelay } from "node:perf_hooks";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { RawNode } from "../shared/preview.ts";
import {
  pageFileSchema,
  projectFileName,
  projectManifestSchema,
  summarizeProjectFile,
} from "../shared/project-file.ts";
import {
  buildProjectFile,
  claimExportSlot,
  MAX_CONCURRENT_EXPORTS,
  packProjectFile,
  type StoredExport,
} from "./export.ts";
import { nodesState, stateNodes } from "./page-doc.ts";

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
  });

  it("names the file after the project", () => {
    expect(projectFileName("Q4 roadmap")).toBe("q4-roadmap.scribble");
    expect(projectFileName("ИАС ПД / схема")).toBe("иас-пд-схема.scribble");
    expect(projectFileName("!!!")).toBe("project.scribble");
  });
});

// A project as the database holds it: pages as their stored documents.
function storedProject(nodes: RawNode[] | Uint8Array): StoredExport {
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

// What the export wrote before it was moved off the main thread: the pages
// decoded, then the synchronous build.
function previousFile(stored: StoredExport, now: Date): Uint8Array {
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

describe("packProjectFile", () => {
  const now = new Date("2026-10-08T12:00:00Z");

  it("packs off the main thread the same files as before", async () => {
    const expected = unzipSync(previousFile(storedProject(NODES), now));
    const packed = unzipSync(await packProjectFile(storedProject(NODES), { now }));
    expect(Object.keys(packed).sort()).toEqual(Object.keys(expected).sort());
    expect(packed).toEqual(expected);
    expect(JSON.parse(strFromU8(packed["pages/1.json"] as Uint8Array))).toEqual({ nodes: NODES });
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
    const packed = await packProjectFile(stored, { now });
    delay.disable();
    const worst = delay.max / 1e6;
    expect(unzipSync(packed)["pages/1.json"]?.length).toBe(Buffer.byteLength(json));
    // Generous: measured 116–142 ms synchronously, 2–8 ms at worst here.
    expect(worst).toBeLessThan(Math.max(40, blocking / 3));
  }, 60_000);

  it("gives up on an export that takes too long or too much memory", async () => {
    await expect(
      packProjectFile(storedProject(NODES), { now, timeoutMs: 1 }),
    ).rejects.toMatchObject({ limit: "time" });
    await expect(
      packProjectFile(storedProject(bigPage()), { now, heapMb: 16 }),
    ).rejects.toMatchObject({ limit: "memory" });
  }, 60_000);
});

describe("claimExportSlot", () => {
  it("lets a few exports run at once and frees a place once", () => {
    const held = Array.from({ length: MAX_CONCURRENT_EXPORTS }, () => claimExportSlot());
    expect(held.every((release) => release !== null)).toBe(true);
    expect(claimExportSlot()).toBeNull();
    held[0]?.();
    held[0]?.();
    const next = claimExportSlot();
    expect(next).not.toBeNull();
    expect(claimExportSlot()).toBeNull();
    for (const release of [...held, next]) release?.();
  });
});
