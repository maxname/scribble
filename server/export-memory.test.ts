import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { exportBytes, exportLimits, packProjectFile } from "./export.ts";
import { nodesState } from "./page-doc.ts";
import { memoryExport } from "./testing.ts";
import { liveWorkers } from "./worker.ts";

const MB = 1024 * 1024;

// The process's memory (RSS: everything, the worker's heap and buffers too;
// `external`/`arrayBuffers`: this thread's buffers), its peak above where it
// was when this started, sampled every 2 ms (the work is off this thread).
function peakMemory() {
  const start = process.memoryUsage();
  const peak = { rss: 0, buffers: 0 };
  const timer = setInterval(() => {
    const now = process.memoryUsage();
    peak.rss = Math.max(peak.rss, now.rss - start.rss);
    peak.buffers = Math.max(
      peak.buffers,
      now.external - start.external,
      now.arrayBuffers - start.arrayBuffers,
    );
  }, 2);
  return () => {
    clearInterval(timer);
    return peak;
  };
}

describe("packProjectFile's memory", () => {
  it("holds a page and the file being built, not the project it reads", async () => {
    // 48 pages of ~4.7 MB documents and 40 MB of icons that do not compress:
    // ~265 MB read. (Before, all of it was read into this thread first, and
    // the worker held every page file and the whole archive at once:
    // measured +264 MB of buffers here and RSS +688 MB for this project.)
    const state = nodesState(
      Array.from({ length: 4000 }, (_, i) => ({
        id: `n${i}`,
        type: "rect",
        x: (i % 100) * 160,
        y: Math.floor(i / 100) * 96,
        width: 128,
        height: 64,
        text: `Сервис ${i} — обработка заказов. ${"x".repeat(1000)}`,
        fillColor: "paper",
      })),
    );
    const { plan, source } = memoryExport({
      name: "Big",
      pages: Array.from({ length: 48 }, (_, i) => ({ name: `P${i + 1}`, state })),
      assets: Array.from({ length: 80 }, (_, i) => ({
        id: `i${i}`,
        name: `i${i}.png`,
        mime: "image/png" as const,
        data: new Uint8Array(randomBytes(500 * 1024)),
      })),
      presets: [],
      colors: [],
    });
    expect(exportBytes(plan)).toBeGreaterThan(260 * MB);

    const heapMb = 128;
    const stop = peakMemory();
    // Within its limits (more than the default 256 MB).
    const file = await packProjectFile(plan, source, { heapMb, limits: exportLimits(512) });
    const peak = stop();
    const fileBytes = file.reduce((sum, chunk) => sum + chunk.length, 0);
    expect(fileBytes).toBeGreaterThan(40 * MB);
    expect(liveWorkers()).toBe(0);
    // Generous bounds (measured: RSS +245–256 MB, this thread's buffers
    // +29–34 MB with a 42 MB file): this thread holds the file and a slice
    // or batch being handed over; the process, the worker's heap and what
    // lives beside it (its isolate, young generation, the page at hand) on
    // top of that.
    expect(peak.buffers).toBeLessThan(fileBytes + 32 * MB);
    expect(peak.rss).toBeLessThan(heapMb * MB + 192 * MB + fileBytes);
  }, 120_000);
});
