import { strToU8, unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { unzipEntry, zipEntries } from "../../shared/zip.ts";
import { canSaveToFile, fileSink, pickSaveFile } from "./download";
import { memorySink, StoredZip } from "./stored-zip";

// A picked file as Chromium has it: writes go to a swap file, put in place on
// close and dropped on abort; `remove` deletes the file.
function pickedFile(before?: Uint8Array<ArrayBuffer>) {
  let content: Blob | null = new Blob(before ? [before] : []);
  let swap: BlobPart[] | null = null;
  const log: string[] = [];
  const writable = {
    write: vi.fn(async (part: Blob | Uint8Array<ArrayBuffer>) => {
      if (!swap) throw new TypeError("The stream is closed");
      swap.push(part);
      log.push(`write ${part instanceof Blob ? part.size : part.length}`);
    }),
    close: vi.fn(async () => {
      log.push("close");
      content = new Blob(swap ?? []);
      swap = null;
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
    writable,
    log,
    // What is on disk (null: no file), and the swap file being written.
    content: () => content,
    swap: () => swap,
  };
}

const bytesOf = async (blob: Blob | null) => new Uint8Array(await (blob as Blob).arrayBuffer());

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

  it("leaves nothing behind when aborted: the swap file dropped, the picked file removed", async () => {
    const file = pickedFile();
    const sink = await fileSink(file.handle);
    await sink.write(strToU8("header"));
    await sink.abort();
    await sink.abort();
    expect(file.log).toEqual(["write 6", "abort", "remove"]);
    expect(file.content()).toBeNull();
    // Later writes are refused.
    await expect(sink.write(strToU8("late"))).rejects.toThrow();
  });

  it("keeps what a file picked to be replaced had, when aborted", async () => {
    const file = pickedFile(strToU8("an older archive"));
    const sink = await fileSink(file.handle);
    await sink.write(strToU8("header"));
    await sink.abort();
    expect(file.log).toEqual(["write 6", "abort"]);
    expect(new TextDecoder().decode(await bytesOf(file.content()))).toBe("an older archive");
  });

  it("removes the file when aborted while it is being put in place", async () => {
    const file = pickedFile();
    const sink = await fileSink(file.handle);
    await sink.write(strToU8("whole"));
    const closing = sink.close();
    const aborting = sink.abort();
    await closing;
    await aborting;
    expect(file.log).toEqual(["write 5", "close", "remove"]);
    expect(file.content()).toBeNull();
  });

  it("removes the picked file when it cannot be written", async () => {
    const file = pickedFile();
    file.handle.createWritable = vi.fn(async () => {
      throw new DOMException("No access", "NotAllowedError");
    });
    await expect(fileSink(file.handle)).rejects.toMatchObject({ name: "NotAllowedError" });
    expect(file.content()).toBeNull();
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
