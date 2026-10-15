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

const dropped = () => new DOMException("The archive was stopped", "InvalidStateError");

// Writes into `file` (from pickSaveFile) as the parts come, holding only the
// one being written. Chromium writes to a swap file («name.crswap») and puts
// it in place on close: the close is the commit. A stop before it (abort)
// drops the swap file, so a file picked to be replaced keeps what it had.
// Once the close has started a stop cannot undo it: abort waits for the
// close, and the new file is there (or, when the close fails, the old one).
//
// The picked file itself is never removed — not on a stop, not on a
// failure: the user chose it, it may have been there before (an empty file
// too), and nothing says reliably whether the picker made it. So a stop
// before the close may leave behind the empty file the picker made.
export async function fileSink(file: FileSystemFileHandle): Promise<ZipSink<void>> {
  const writable = await file.createWritable();
  let closing: Promise<void> | null = null;
  let aborted = false;
  return {
    write: (part) => (aborted || closing ? Promise.reject(dropped()) : writable.write(part)),
    close: () => {
      if (aborted) return Promise.reject(dropped());
      closing ??= writable.close();
      return closing;
    },
    abort: async () => {
      if (closing) {
        // Too late: it is being (or was) put in place.
        await closing.catch(() => {});
        return;
      }
      if (aborted) return;
      aborted = true;
      await writable.abort().catch(() => {});
    },
  };
}
