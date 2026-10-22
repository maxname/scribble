import type { ZipSink } from "./stored-zip";

// Saves a blob as a file in the browser's downloads.
export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// The browser's «Save as» that hands back a file to write as it is made
// (File System Access; Chromium) — not in TypeScript's DOM types.
interface SavePickerOptions {
  suggestedName?: string;
  // Remembers the folder picked last under this id.
  id?: string;
  startIn?: "downloads" | "documents" | "desktop";
  types?: { description: string; accept: Record<string, string[]> }[];
}
type SaveFilePicker = (options?: SavePickerOptions) => Promise<FileSystemFileHandle>;

function savePicker(): SaveFilePicker | null {
  if (typeof window === "undefined") return null;
  const picker = (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker;
  return typeof picker === "function" ? (picker as SaveFilePicker) : null;
}

// Whether files can be written where the user picks as they are made
// (Chromium); elsewhere they are made in memory and downloaded.
export const canSaveToFile = (): boolean => savePicker() !== null;

export interface SaveFileType {
  // «ZIP-архив»
  description: string;
  mime: string;
  // ".zip"
  extension: string;
}

// Asks where to save `name`, starting in Downloads (then where it was saved
// last). Null when the browser cannot ask (Firefox, Safari) or refuses to
// (e.g. in a cross-origin frame): download() it then. Rejects with an
// AbortError when the user cancels. Call it straight from the click: the
// picker needs the user's gesture.
export async function pickSaveFile(
  name: string,
  { description, mime, extension }: SaveFileType,
): Promise<FileSystemFileHandle | null> {
  const picker = savePicker();
  if (!picker) return null;
  try {
    return await picker.call(window, {
      suggestedName: name,
      id: "scribble-export",
      startIn: "downloads",
      types: [{ description, accept: { [mime]: [extension] } }],
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return null;
  }
}

// Removes the file where the browser can (Chromium; not in TypeScript's DOM
// types); else, or when it fails, the file stays.
async function remove(file: FileSystemFileHandle): Promise<void> {
  const removable = file as FileSystemFileHandle & { remove?: () => Promise<void> };
  await removable.remove?.().catch(() => {});
}

// The picker makes the file (empty) as soon as it is picked: removed when
// nothing went into it. A file that was there before keeps what it had.
async function removeIfEmpty(file: FileSystemFileHandle): Promise<void> {
  const empty = await file.getFile().then(
    (content) => content.size === 0,
    () => false,
  );
  if (empty) await remove(file);
}

// Writes into `file` (from pickSaveFile) as the parts come, holding only the
// one being written. Chromium writes to a swap file («name.crswap») and puts
// it in place on close; abort drops the swap file and removes the empty file
// the picker made, so a stopped or failed archive leaves nothing behind —
// stopped while it is being put in place, the finished file is removed.
export async function fileSink(file: FileSystemFileHandle): Promise<ZipSink<void>> {
  let writable: FileSystemWritableFileStream;
  try {
    writable = await file.createWritable();
  } catch (error) {
    await removeIfEmpty(file);
    throw error;
  }
  let closing: Promise<void> | null = null;
  let aborted = false;
  return {
    write: (part) => writable.write(part),
    close: () => {
      closing = writable.close();
      return closing;
    },
    abort: async () => {
      if (aborted) return;
      aborted = true;
      if (closing) {
        const closed = await closing.then(
          () => true,
          () => false,
        );
        if (closed) {
          await remove(file);
          return;
        }
      } else {
        await writable.abort().catch(() => {});
      }
      await removeIfEmpty(file);
    },
  };
}
