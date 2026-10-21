import { strFromU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ArchiveTooLarge, memorySink, ZIP_MAX_BYTES, type ZipSink } from "@/lib/stored-zip";
import {
  ARCHIVE_MEMORY_LIMIT,
  type ArchivePage,
  type ArchiveProgress,
  archiveEstimate,
  archiveLimit,
  archiveOutgrewText,
  archivePages,
  archiveTooLargeText,
  formatBytes,
  type OpenedPage,
  PNG_BYTES_PER_PIXEL,
  progressLabel,
  progressShare,
  readingOrder,
  uniqueName,
} from "./archive-pages";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const picture = (text: string) => new Blob([text], { type: "image/png" });
const utf8 = (text: string) => new TextEncoder().encode(text).length;
// What a fileLikeSink notes for a picture's header and for its bytes.
const header = (name: string) => `write ${30 + utf8(name)}`;
const data = (text: string) => `write ${utf8(text)}`;

// Pages drawn by name: each picture's bytes say which frame (or page) it is.
// Everything the archive does is in `log`.
function fakePages(frames: Record<string, string[]>, log: string[] = []) {
  const open = vi.fn(async (page: ArchivePage): Promise<OpenedPage> => {
    log.push(`open ${page.name}`);
    return {
      frames: (frames[page.name] ?? []).map((name) => ({ id: `${page.id}:${name}`, name })),
      draw: async (frame) => {
        log.push(`draw ${frame ?? page.name}`);
        return picture(frame ?? page.name);
      },
      close: () => log.push(`close ${page.name}`),
    };
  });
  return { open, log };
}

// A sink like a file being written: each part noted in `log` as it comes
// («write 12»), «close», «abort»; the archive is what was written.
function fileLikeSink(log: string[]) {
  const parts: BlobPart[] = [];
  const sink: ZipSink<Blob> = {
    write: async (part) => {
      parts.push(part);
      log.push(`write ${part instanceof Blob ? part.size : part.length}`);
    },
    close: async () => {
      log.push("close");
      return new Blob(parts);
    },
    abort: vi.fn(async () => {
      log.push("abort");
    }),
  };
  return sink;
}

const files = async (archive: Blob) =>
  Object.fromEntries(
    Object.entries(unzipSync(new Uint8Array(await archive.arrayBuffer()))).map(([name, data]) => [
      name,
      strFromU8(data),
    ]),
  );

const PAGES: ArchivePage[] = [
  { id: "a", name: "Схема" },
  { id: "b", name: "Без фреймов" },
];

afterEach(() => {
  vi.useRealTimers();
});

describe("progress", () => {
  it("says where the drawing is", () => {
    expect(progressLabel({ page: 2, pages: 5, frame: 3, frames: 8 })).toBe(
      "Страница 2 из 5 · фрейм 3 из 8",
    );
    expect(progressLabel({ page: 1, pages: 1, frame: 0, frames: 0 })).toBe("Страница 1 из 1");
  });

  it("counts pages equally, frames within their page", () => {
    expect(progressShare({ page: 1, pages: 4, frame: 1, frames: 2 })).toBe(0);
    expect(progressShare({ page: 1, pages: 4, frame: 2, frames: 2 })).toBe(0.125);
    expect(progressShare({ page: 3, pages: 4, frame: 0, frames: 0 })).toBe(0.5);
    expect(progressShare({ page: 0, pages: 0, frame: 0, frames: 0 })).toBe(0);
  });
});

describe("uniqueName", () => {
  it("numbers repeated names, whatever their case", () => {
    const used = new Set<string>();
    expect(uniqueName(used, "Схема.png")).toBe("Схема.png");
    expect(uniqueName(used, "схема.png")).toBe("схема (2).png");
    expect(uniqueName(used, "Схема.png")).toBe("Схема (3).png");
  });
});

describe("the archive's size", () => {
  it("is estimated from the pictures' sizes, unknown ones by their headers", () => {
    expect(archiveEstimate([])).toBe(22);
    expect(archiveEstimate([null])).toBe(22 + 256);
    expect(archiveEstimate([{ width: 1000, height: 500 }, null])).toBe(
      22 + 2 * 256 + 1000 * 500 * PNG_BYTES_PER_PIXEL,
    );
    // Sixty frames of 8192 × 8192 px: past what memory holds, within ZIP's.
    const sixty = archiveEstimate(Array(60).fill({ width: 8192, height: 8192 }));
    expect(sixty).toBeGreaterThan(ARCHIVE_MEMORY_LIMIT);
    expect(sixty).toBeLessThan(ZIP_MAX_BYTES);
  });

  it("is written in KB, MB and GB", () => {
    expect(formatBytes(100)).toBe("1 КБ");
    expect(formatBytes(640 * 1024)).toBe("640 КБ");
    expect(formatBytes(1.25 * 1024 * 1024)).toBe("1,3 МБ");
    expect(formatBytes(ARCHIVE_MEMORY_LIMIT)).toBe("512 МБ");
    expect(formatBytes(1.2 * 1024 ** 3)).toBe("1,2 ГБ");
    expect(formatBytes(ZIP_MAX_BYTES)).toBe("4 ГБ");
  });

  it("is limited by memory, or by ZIP when written to a file as it is made", () => {
    expect(archiveLimit(false)).toBe(ARCHIVE_MEMORY_LIMIT);
    expect(archiveLimit(true)).toBe(ZIP_MAX_BYTES);
    expect(archiveTooLargeText(ARCHIVE_MEMORY_LIMIT, { toFile: false, scale: 2 })).toBeNull();
    expect(archiveTooLargeText(1.2 * 1024 ** 3, { toFile: false, scale: 2 })).toBe(
      "Архив получится около 1,2 ГБ — больше, чем можно собрать в памяти браузера (до 512 МБ). " +
        "Выберите меньше фреймов или масштаб 1×.",
    );
    // Already at 1×: fewer frames is all there is to suggest.
    expect(archiveTooLargeText(600 * 1024 ** 2, { toFile: false, scale: 1 })).toBe(
      "Архив получится около 600 МБ — больше, чем можно собрать в памяти браузера (до 512 МБ). " +
        "Выберите меньше фреймов.",
    );
    expect(archiveTooLargeText(1.2 * 1024 ** 3, { toFile: true, scale: 2 })).toBeNull();
    expect(archiveTooLargeText(4.6 * 1024 ** 3, { toFile: true, scale: 3 })).toBe(
      "Архив получится около 4,6 ГБ — больше 4 ГБ, предела ZIP-архива. " +
        "Выберите меньше фреймов или масштаб 1×.",
    );
  });

  it("says what stopped it when it outgrew its limit", () => {
    expect(archiveOutgrewText(new ArchiveTooLarge(ARCHIVE_MEMORY_LIMIT, 6e8), 2)).toBe(
      "Архив вырос больше 512 МБ — больше не собрать в памяти браузера. " +
        "Выберите меньше фреймов или масштаб 1×.",
    );
    expect(archiveOutgrewText(new ArchiveTooLarge(ZIP_MAX_BYTES, 5e9), 1)).toBe(
      "Архив вырос больше 4 ГБ — это предел ZIP-архива. Выберите меньше фреймов.",
    );
  });
});

describe("archivePages", () => {
  it("draws every frame, a page without frames whole, in a folder per page", async () => {
    const { open, log } = fakePages({ Схема: ["API", "API", "БД"] });
    const progress: ArchiveProgress[] = [];
    const archive = await archivePages({
      pages: PAGES,
      sink: memorySink(),
      open,
      onProgress: (step) => progress.push(step),
    });
    expect(await files(archive)).toEqual({
      "Схема/API.png": "a:API",
      "Схема/API (2).png": "a:API",
      "Схема/БД.png": "a:БД",
      "Без фреймов/Без фреймов.png": "Без фреймов",
    });
    expect(progress.map(progressLabel)).toEqual([
      "Страница 1 из 2 · фрейм 1 из 3",
      "Страница 1 из 2 · фрейм 2 из 3",
      "Страница 1 из 2 · фрейм 3 из 3",
      "Страница 2 из 2",
    ]);
    // One page open at a time.
    expect(log).toEqual([
      "open Схема",
      "draw a:API",
      "draw a:API",
      "draw a:БД",
      "close Схема",
      "open Без фреймов",
      "draw Без фреймов",
      "close Без фреймов",
    ]);
  });

  it("writes each picture as soon as it is drawn: the same archive as in memory", async () => {
    // One time for both archives, so they can be compared byte for byte.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 15, 9, 30));
    const frames = { Схема: ["API", "БД"] };
    const log: string[] = [];
    const streamed = await archivePages({
      pages: PAGES,
      sink: fileLikeSink(log),
      open: fakePages(frames, log).open,
    });
    // Header and picture written before the next one is drawn; the directory
    // at the end.
    expect(log).toEqual([
      "open Схема",
      "draw a:API",
      header("Схема/API.png"),
      data("a:API"),
      "draw a:БД",
      header("Схема/БД.png"),
      data("a:БД"),
      "close Схема",
      "open Без фреймов",
      "draw Без фреймов",
      header("Без фреймов/Без фреймов.png"),
      data("Без фреймов"),
      "close Без фреймов",
      expect.stringMatching(/^write \d+$/),
      "close",
    ]);
    const inMemory = await archivePages({
      pages: PAGES,
      sink: memorySink(),
      open: fakePages(frames).open,
    });
    expect(Buffer.from(await streamed.arrayBuffer())).toEqual(
      Buffer.from(await inMemory.arrayBuffer()),
    );
  });

  it("takes only the picked frames, no folder for one page, skips empty pictures", async () => {
    const { open } = fakePages({ Схема: ["API", "БД", "Пусто"] });
    const archive = await archivePages({
      pages: [{ id: "a", name: "Схема" }],
      sink: memorySink(),
      frames: new Set(["a:БД", "a:Пусто", "b:Сеть"]),
      // «Пусто» has nothing to draw.
      open: async (page) => {
        const opened = await open(page);
        return {
          ...opened,
          draw: async (frame) => (frame === "a:Пусто" ? null : opened.draw(frame)),
        };
      },
    });
    expect(await files(archive)).toEqual({ "БД.png": "a:БД" });

    // A page whose frames are all left out gives nothing (not the whole page).
    const { open: openOther, log } = fakePages({ Другая: ["Сеть"] });
    const none = await archivePages({
      pages: [{ id: "b", name: "Другая" }],
      sink: memorySink(),
      frames: new Set(["a:БД"]),
      open: openOther,
    });
    expect(await files(none)).toEqual({});
    expect(log).toEqual(["open Другая", "close Другая"]);
  });

  it("stops at its limit, dropping what it wrote", async () => {
    const log: string[] = [];
    const sink = fileLikeSink(log);
    // Room for the first picture only.
    const archive = archivePages({
      pages: [{ id: "a", name: "Схема" }],
      sink,
      limit: 30 + 46 + 2 * utf8("API.png") + utf8("a:API") + 22,
      open: fakePages({ Схема: ["API", "БД", "Сеть"] }, log).open,
    });
    await expect(archive).rejects.toBeInstanceOf(ArchiveTooLarge);
    expect(log).toEqual([
      "open Схема",
      "draw a:API",
      header("API.png"),
      data("a:API"),
      "draw a:БД",
      "close Схема",
      "abort",
    ]);
  });

  it("drops what was written at once when stopped, and settles once the picture in flight is done and its page closed", async () => {
    const controller = new AbortController();
    const inFlight = deferred<Blob>();
    const log: string[] = [];
    const progress: ArchiveProgress[] = [];
    const open = vi.fn(
      async (page: ArchivePage): Promise<OpenedPage> => ({
        frames: [
          { id: "1", name: "Первый" },
          { id: "2", name: "Второй" },
          { id: "3", name: "Третий" },
        ],
        draw: async (frame) => {
          log.push(`draw ${frame}`);
          return frame === "2" ? inFlight.promise : picture(frame ?? "");
        },
        close: () => log.push(`close ${page.name}`),
      }),
    );
    let settled = false;
    const archive = archivePages({
      pages: PAGES,
      sink: fileLikeSink(log),
      open,
      onProgress: (step) => progress.push(step),
      signal: controller.signal,
    }).finally(() => {
      settled = true;
    });
    await vi.waitFor(() => expect(log).toContain("draw 2"));
    controller.abort();
    // What was written is dropped at once; the picture in flight is not
    // interrupted, and the archive is not over until it is.
    const first = [header("Схема/Первый.png"), data("1")];
    await vi.waitFor(() => expect(log).toEqual(["draw 1", ...first, "draw 2", "abort"]));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(settled).toBe(false);
    inFlight.resolve(picture("2"));
    await expect(archive).rejects.toBe(controller.signal.reason);
    expect(log).toEqual(["draw 1", ...first, "draw 2", "abort", "close Схема"]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(progress).toHaveLength(2);
  });

  it("hands the signal to the page being opened", async () => {
    const controller = new AbortController();
    const sink = fileLikeSink([]);
    const open = vi.fn(
      (_page: ArchivePage, signal?: AbortSignal) =>
        new Promise<OpenedPage>((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        }),
    );
    const archive = archivePages({ pages: PAGES, sink, open, signal: controller.signal });
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(open).toHaveBeenCalledWith(PAGES[0], controller.signal);
    controller.abort();
    // The opening stops with it: over at once.
    await expect(archive).rejects.toBe(controller.signal.reason);
    expect(sink.abort).toHaveBeenCalled();
  });

  it("closes a page that opens after it was stopped, drawing nothing", async () => {
    const controller = new AbortController();
    const opening = deferred<OpenedPage>();
    const draw = vi.fn(async () => picture("x"));
    const close = vi.fn();
    const sink = fileLikeSink([]);
    const archive = archivePages({
      pages: PAGES,
      sink,
      // Opens whatever the signal says.
      open: () => opening.promise,
      signal: controller.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    await vi.waitFor(() => expect(sink.abort).toHaveBeenCalled());
    opening.resolve({ frames: [{ id: "1", name: "Фрейм" }], draw, close });
    await expect(archive).rejects.toBe(controller.signal.reason);
    expect(close).toHaveBeenCalledTimes(1);
    expect(draw).not.toHaveBeenCalled();
  });

  it("rejects with the stop whichever step noticed it", async () => {
    const controller = new AbortController();
    const log: string[] = [];
    const writing = deferred<void>();
    let dropped = false;
    // A file being written: a write in flight when it is dropped fails.
    const sink: ZipSink<Blob> = {
      write: async (part) => {
        log.push(`write ${part instanceof Blob ? part.size : part.length}`);
        if (log.length === 2) await writing.promise;
        if (dropped) throw new TypeError("The stream was aborted");
      },
      close: async () => new Blob([]),
      abort: async () => {
        dropped = true;
      },
    };
    const archive = archivePages({
      pages: PAGES,
      sink,
      open: fakePages({ Схема: ["API"] }).open,
      signal: controller.signal,
    });
    await vi.waitFor(() => expect(log).toHaveLength(2));
    controller.abort();
    writing.resolve();
    await expect(archive).rejects.toBe(controller.signal.reason);
  });

  it("drops what it wrote when aborted before it started", async () => {
    const controller = new AbortController();
    controller.abort();
    const sink = fileLikeSink([]);
    const open = vi.fn();
    await expect(
      archivePages({ pages: PAGES, sink, open, signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(sink.abort).toHaveBeenCalled());
    expect(open).not.toHaveBeenCalled();
  });

  it("closes the page and drops what it wrote when a picture fails", async () => {
    const close = vi.fn();
    const sink = fileLikeSink([]);
    const archive = archivePages({
      pages: PAGES,
      sink,
      open: async () => ({
        frames: [],
        draw: async () => {
          throw new Error("Страница не загрузилась");
        },
        close,
      }),
    });
    await expect(archive).rejects.toThrow("Страница не загрузилась");
    expect(close).toHaveBeenCalledTimes(1);
    expect(sink.abort).toHaveBeenCalledTimes(1);
  });

  // Saving is the sink's close (a file being written is put in place): a
  // stop before it drops the archive, a stop during it cannot undo it.
  describe("saved", () => {
    // A sink whose close waits until `closed` settles.
    function closingSink(log: string[], closed: Promise<void>) {
      const sink = fileLikeSink(log);
      const close = sink.close;
      sink.close = async () => {
        const archive = await close();
        await closed;
        log.push("closed");
        return archive;
      };
      return sink;
    }

    it("says when it starts, and resolves with the archive though stopped meanwhile", async () => {
      const controller = new AbortController();
      const log: string[] = [];
      const closed = deferred<void>();
      const onSaving = vi.fn(() => log.push("saving"));
      const archive = archivePages({
        pages: PAGES,
        sink: closingSink(log, closed.promise),
        open: fakePages({ Схема: ["API"] }, log).open,
        signal: controller.signal,
        onSaving,
      });
      await vi.waitFor(() => expect(log).toContain("close"));
      expect(log.slice(-3)).toEqual([expect.stringMatching(/^write \d+$/), "saving", "close"]);
      controller.abort();
      closed.resolve();
      expect(Object.keys(await files(await archive))).toEqual([
        "Схема/API.png",
        "Без фреймов/Без фреймов.png",
      ]);
      expect(onSaving).toHaveBeenCalledTimes(1);
      // Never dropped.
      expect(log).not.toContain("abort");
    });

    it("rejects with the failure, not as stopped, when the save fails after a stop", async () => {
      const controller = new AbortController();
      const log: string[] = [];
      const failure = new DOMException("Aborted due to a failed check", "AbortError");
      const closed = deferred<void>();
      const sink = closingSink(
        log,
        closed.promise.then(() => Promise.reject(failure)),
      );
      const archive = archivePages({
        pages: PAGES,
        sink,
        open: fakePages({}).open,
        signal: controller.signal,
      });
      await vi.waitFor(() => expect(log).toContain("close"));
      controller.abort();
      closed.resolve();
      await expect(archive).rejects.toBe(failure);
    });

    it("is not reached when stopped while the directory is written", async () => {
      const controller = new AbortController();
      const log: string[] = [];
      const sink = fileLikeSink(log);
      const write = sink.write;
      // The directory: the last write, after the pictures' 4.
      const directory = deferred<void>();
      sink.write = async (part) => {
        await write(part);
        if (log.filter((line) => line.startsWith("write")).length === 5) await directory.promise;
      };
      const onSaving = vi.fn();
      const archive = archivePages({
        pages: PAGES,
        sink,
        open: fakePages({ Схема: ["API"] }).open,
        signal: controller.signal,
        onSaving,
      });
      await vi.waitFor(() => expect(log).toHaveLength(5));
      controller.abort();
      directory.resolve();
      await expect(archive).rejects.toBe(controller.signal.reason);
      expect(log.at(-1)).toBe("abort");
      expect(log).not.toContain("close");
      expect(onSaving).not.toHaveBeenCalled();
    });
  });
});

describe("the export dialog's frames", () => {
  it("go in reading order, those without a place last as given", () => {
    const frames = [
      { id: "c", x: 0, y: 1200 },
      { id: "b", x: 1700, y: 0 },
      { id: "a", x: 0, y: 0 },
      { id: "old" },
      { id: "d", x: 1700, y: 1200 },
    ];
    expect(readingOrder(frames).map((frame) => frame.id)).toEqual(["a", "b", "c", "d", "old"]);
  });
});
