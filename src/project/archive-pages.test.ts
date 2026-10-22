import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import {
  type ArchivePage,
  type ArchiveProgress,
  archivePages,
  type OpenedPage,
  progressLabel,
  progressShare,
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

// Pages drawn by name: each picture's bytes say which frame (or page) it is.
// Everything the archive does is in `log`.
function fakePages(frames: Record<string, string[]>) {
  const log: string[] = [];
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

describe("archivePages", () => {
  it("draws every frame, a page without frames whole, in a folder per page", async () => {
    const { open, log } = fakePages({ Схема: ["API", "API", "БД"] });
    const progress: ArchiveProgress[] = [];
    const archive = await archivePages({
      pages: PAGES,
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

  it("takes only the picked frames, no folder for one page, skips empty pictures", async () => {
    const { open } = fakePages({ Схема: ["API", "БД", "Пусто"] });
    const archive = await archivePages({
      pages: [{ id: "a", name: "Схема" }],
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
      frames: new Set(["a:БД"]),
      open: openOther,
    });
    expect(await files(none)).toEqual({});
    expect(log).toEqual(["open Другая", "close Другая"]);
  });

  it("stops at once when aborted, closing the page after the picture in flight", async () => {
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
    const archive = archivePages({
      pages: PAGES,
      open,
      onProgress: (step) => progress.push(step),
      signal: controller.signal,
    });
    await vi.waitFor(() => expect(log).toContain("draw 2"));
    controller.abort();
    await expect(archive).rejects.toMatchObject({ name: "AbortError" });
    // The picture in flight is not interrupted; the page is closed after it.
    expect(log).toEqual(["draw 1", "draw 2"]);
    inFlight.resolve(picture("2"));
    await vi.waitFor(() => expect(log).toEqual(["draw 1", "draw 2", "close Схема"]));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(open).toHaveBeenCalledTimes(1);
    expect(progress).toHaveLength(2);
  });

  it("closes a page that opens after it was aborted, drawing nothing", async () => {
    const controller = new AbortController();
    const opening = deferred<OpenedPage>();
    const draw = vi.fn(async () => picture("x"));
    const close = vi.fn();
    const archive = archivePages({
      pages: PAGES,
      open: () => opening.promise,
      signal: controller.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    await expect(archive).rejects.toMatchObject({ name: "AbortError" });
    opening.resolve({ frames: [{ id: "1", name: "Фрейм" }], draw, close });
    await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(draw).not.toHaveBeenCalled();
  });

  it("closes the page when a picture fails", async () => {
    const close = vi.fn();
    const archive = archivePages({
      pages: PAGES,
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
  });
});
