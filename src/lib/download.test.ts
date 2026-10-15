import { strToU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ArchivePage, archivePages, type OpenedPage } from "@/project/archive-pages";
import { unzipEntry, zipEntries } from "../../shared/zip.ts";
import { canSaveToFile, fileSink, pickSaveFile } from "./download";
import { memorySink, StoredZip } from "./stored-zip";

function gate() {
  let open!: () => void;
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { passed, open };
}

// A picked file as Chromium has it: writes go to a swap file, put in place on
// close (the commit) and dropped on abort or when the close fails; `remove`
// deletes the file. `before`: what it had (a file picked to be replaced);
// none: the picker made it, empty — which an empty file that was there looks
// the same as. `held`: writes or the close wait until let through, so a
// stop can come in the middle of them.
function pickedFile({
  before,
  closeFails = false,
}: {
  before?: Uint8Array<ArrayBuffer>;
  closeFails?: boolean;
} = {}) {
  let content: Blob | null = new Blob(before ? [before] : []);
  let swap: BlobPart[] | null = null;
  const log: string[] = [];
  const held: { write?: ReturnType<typeof gate>; close?: ReturnType<typeof gate> } = {};
  const writable = {
    write: vi.fn(async (part: Blob | Uint8Array<ArrayBuffer>) => {
      if (!swap) throw new TypeError("The stream is closed");
      log.push(`write ${part instanceof Blob ? part.size : part.length}`);
      await held.write?.passed;
      if (!swap) throw new TypeError("The stream was aborted");
      swap.push(part);
    }),
    close: vi.fn(async () => {
      if (!swap) throw new TypeError("The stream is closed");
      log.push("close");
      await held.close?.passed;
      const written = swap;
      swap = null;
      if (closeFails) {
        throw new DOMException("Aborted due to a failed check", "AbortError");
      }
      content = new Blob(written);
    }),
    abort: vi.fn(async () => {
      log.push("abort");
      swap = null;
    }),
  };
  const handle = {
    kind: "file",
    name: "Проект-png.zip",
    createWritable: vi.fn(async () => {
      swap = [];
      return writable;
    }),
    getFile: vi.fn(async () => {
      if (!content) throw new DOMException("A requested file could not be found", "NotFoundError");
      return content;
    }),
    remove: vi.fn(async () => {
      log.push("remove");
      content = null;
    }),
  };
  return {
    handle: handle as unknown as FileSystemFileHandle,
    // Deletes the file (Chromium's handle.remove()).
    remove: handle.remove,
    writable,
    log,
    held,
    // What is on disk (null: no file), and the swap file being written.
    content: () => content,
    swap: () => swap,
  };
}

const bytesOf = async (blob: Blob | null) => new Uint8Array(await (blob as Blob).arrayBuffer());
// What the file holds as text (null: there is no file).
const text = async (blob: Blob | null) => (blob ? blob.text() : null);

// Not quite random, not compressible either: a stand-in for PNG data.
function noise(length: number, seed: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  let x = seed;
  for (let i = 0; i < length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    bytes[i] = x & 0xff;
  }
  return bytes;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fileSink", () => {
  it("writes an archive into the file as it is made, the same as built in memory", async () => {
    const at = new Date(2026, 9, 15, 9, 30);
    const pictures: [string, Blob][] = [
      ["Схема/Контекст.png", new Blob([noise(1.5 * 1024 * 1024, 7)])],
      ["Схема/Контейнеры.png", new Blob([noise(3000, 11)])],
      ["Черновик.png", new Blob([strToU8("png")])],
    ];
    const file = pickedFile();
    const streamed = new StoredZip(await fileSink(file.handle), { at });
    const inMemory = new StoredZip(memorySink(), { at });
    for (const [name, picture] of pictures) {
      await streamed.add(name, picture);
      await inMemory.add(name, picture);
      // On its way to disk already: only the picture being added is held.
      expect(file.writable.write).toHaveBeenLastCalledWith(picture);
    }
    await streamed.finish();
    expect(file.swap()).toBeNull();
    const written = await bytesOf(file.content());
    const built = await bytesOf(await inMemory.finish());
    expect(Buffer.from(written).equals(Buffer.from(built))).toBe(true);

    // A valid ZIP for fflate and for our own reader.
    expect(Object.keys(unzipSync(written))).toEqual(pictures.map(([name]) => name));
    const entries = zipEntries(written, 10);
    for (const [name, picture] of pictures) {
      const entry = entries.get(name);
      expect(entry).toMatchObject({ method: 0, size: picture.size });
      const bytes = entry ? unzipEntry(written, entry) : null;
      expect(bytes && Buffer.from(bytes).equals(Buffer.from(await bytesOf(picture)))).toBe(true);
    }
  });

  it("refuses writes after a stop", async () => {
    const file = pickedFile();
    const sink = await fileSink(file.handle);
    await sink.abort();
    await sink.abort();
    expect(file.log).toEqual(["abort"]);
    await expect(sink.write(strToU8("late"))).rejects.toThrow();
  });

  it("leaves the picked file as it is when it cannot be written", async () => {
    const file = pickedFile({ before: strToU8("an older archive") });
    file.handle.createWritable = vi.fn(async () => {
      throw new DOMException("No access", "NotAllowedError");
    });
    await expect(fileSink(file.handle)).rejects.toMatchObject({ name: "NotAllowedError" });
    expect(await text(file.content())).toBe("an older archive");
    expect(file.remove).not.toHaveBeenCalled();
  });
});

// The file the user picked is never removed, whenever a stop comes: before
// the close (the commit) the swap file is dropped and the file keeps what it
// had; once the close has started it cannot be undone — the stop waits for
// it, and the new archive is there (or, when the close fails, what was there
// before).
describe("fileSink stopped", () => {
  const targets = {
    // The picker made it (empty) when it was picked.
    new: undefined,
    existing: strToU8("an older archive"),
    "empty existing": new Uint8Array(0),
  };
  const archive = "the whole archive";

  for (const [target, before] of Object.entries(targets)) {
    const had = before ? new TextDecoder().decode(before) : "";

    describe(`(${target} target)`, () => {
      it("before anything is written: the file keeps what it had", async () => {
        const file = pickedFile({ before });
        const sink = await fileSink(file.handle);
        await sink.abort();
        // Nothing is saved after it either.
        await expect(sink.close()).rejects.toThrow();
        expect(file.log).toEqual(["abort"]);
        expect(await text(file.content())).toBe(had);
        expect(file.remove).not.toHaveBeenCalled();
      });

      it("while a part is being written: the file keeps what it had", async () => {
        const file = pickedFile({ before });
        const sink = await fileSink(file.handle);
        await sink.write(strToU8("header"));
        file.held.write = gate();
        const writing = sink.write(strToU8(archive)).catch(() => {});
        await vi.waitFor(() => expect(file.log).toContain(`write ${archive.length}`));
        await sink.abort();
        file.held.write.open();
        await writing;
        await expect(sink.close()).rejects.toThrow();
        expect(file.log).toEqual(["write 6", `write ${archive.length}`, "abort"]);
        expect(await text(file.content())).toBe(had);
        expect(file.remove).not.toHaveBeenCalled();
      });

      for (const closeFails of [false, true]) {
        const outcome = closeFails
          ? "the close fails: the file keeps what it had"
          : "the archive is saved";
        it(`while it is being put in place, too late to undo — ${outcome}`, async () => {
          const file = pickedFile({ before, closeFails });
          const sink = await fileSink(file.handle);
          await sink.write(strToU8(archive));
          file.held.close = gate();
          const closing = sink.close().then(
            () => "saved",
            (error: Error) => error.name,
          );
          await vi.waitFor(() => expect(file.log).toContain("close"));
          let stopped = false;
          const stopping = sink.abort().then(() => {
            stopped = true;
          });
          // The stop waits for the close: it cannot undo it.
          await new Promise((resolve) => setTimeout(resolve, 5));
          expect(stopped).toBe(false);
          file.held.close.open();
          await stopping;
          expect(await closing).toBe(closeFails ? "AbortError" : "saved");
          expect(file.log).toEqual([`write ${archive.length}`, "close"]);
          expect(await text(file.content())).toBe(closeFails ? had : archive);
          expect(file.writable.abort).not.toHaveBeenCalled();
          expect(file.remove).not.toHaveBeenCalled();
        });

        it(`after it was put in place — ${outcome}`, async () => {
          const file = pickedFile({ before, closeFails });
          const sink = await fileSink(file.handle);
          await sink.write(strToU8(archive));
          const closed = await sink.close().then(
            () => "saved",
            (error: Error) => error.name,
          );
          await sink.abort();
          expect(closed).toBe(closeFails ? "AbortError" : "saved");
          expect(file.log).toEqual([`write ${archive.length}`, "close"]);
          expect(await text(file.content())).toBe(closeFails ? had : archive);
          expect(file.remove).not.toHaveBeenCalled();
        });
      }
    });
  }
});

// The PNG archive (archive-pages.ts) written into a file picked to be
// replaced, stopped on its way.
describe("the PNG archive into a picked file", () => {
  const pages: ArchivePage[] = [{ id: "a", name: "Схема" }];
  const opener =
    (drawn?: Promise<void>) =>
    async (page: ArchivePage): Promise<OpenedPage> => ({
      frames: [],
      draw: async () => {
        await drawn;
        return new Blob([strToU8(`picture of ${page.name}`)]);
      },
      close: () => {},
    });

  it("stopped while it is being saved: saved all the same, and it says so", async () => {
    const file = pickedFile({ before: strToU8("an older archive") });
    file.held.close = gate();
    const controller = new AbortController();
    const onSaving = vi.fn();
    const archive = archivePages({
      pages,
      open: opener(),
      sink: await fileSink(file.handle),
      signal: controller.signal,
      onSaving,
    });
    await vi.waitFor(() => expect(file.log).toContain("close"));
    expect(onSaving).toHaveBeenCalledTimes(1);
    controller.abort();
    file.held.close.open();
    await expect(archive).resolves.toBeUndefined();
    expect(Object.keys(unzipSync(await bytesOf(file.content())))).toEqual(["Схема.png"]);
    expect(file.writable.abort).not.toHaveBeenCalled();
    expect(file.remove).not.toHaveBeenCalled();
  });

  it("stopped while it is being drawn: the file keeps what it had", async () => {
    const file = pickedFile({ before: strToU8("an older archive") });
    const drawn = gate();
    const controller = new AbortController();
    const onSaving = vi.fn();
    const archive = archivePages({
      pages,
      open: opener(drawn.passed),
      sink: await fileSink(file.handle),
      signal: controller.signal,
      onSaving,
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    controller.abort();
    drawn.open();
    await expect(archive).rejects.toBe(controller.signal.reason);
    expect(onSaving).not.toHaveBeenCalled();
    expect(file.log).toEqual(["abort"]);
    expect(await text(file.content())).toBe("an older archive");
    expect(file.remove).not.toHaveBeenCalled();
  });
});

describe("pickSaveFile", () => {
  it("is not there outside Chromium: download() then", async () => {
    vi.stubGlobal("window", {});
    expect(canSaveToFile()).toBe(false);
    expect(
      await pickSaveFile("a.zip", {
        description: "ZIP",
        mime: "application/zip",
        extension: ".zip",
      }),
    ).toBeNull();
  });

  it("asks where to save, starting in Downloads", async () => {
    const { handle } = pickedFile();
    const showSaveFilePicker = vi.fn(async () => handle);
    vi.stubGlobal("window", { showSaveFilePicker });
    expect(canSaveToFile()).toBe(true);
    const type = { description: "ZIP-архив", mime: "application/zip", extension: ".zip" };
    expect(await pickSaveFile("Проект-png.zip", type)).toBe(handle);
    expect(showSaveFilePicker).toHaveBeenCalledWith({
      suggestedName: "Проект-png.zip",
      id: "scribble-export",
      startIn: "downloads",
      types: [{ description: "ZIP-архив", accept: { "application/zip": [".zip"] } }],
    });
  });

  it("rejects when the user cancels, gives null when the browser refuses", async () => {
    const type = { description: "ZIP", mime: "application/zip", extension: ".zip" };
    vi.stubGlobal("window", {
      showSaveFilePicker: async () => {
        throw new DOMException("The user aborted a request.", "AbortError");
      },
    });
    await expect(pickSaveFile("a.zip", type)).rejects.toMatchObject({ name: "AbortError" });
    vi.stubGlobal("window", {
      showSaveFilePicker: async () => {
        throw new DOMException("Cross origin sub frames aren't allowed", "SecurityError");
      },
    });
    expect(await pickSaveFile("a.zip", type)).toBeNull();
  });
});
