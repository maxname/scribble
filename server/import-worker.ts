// Unpacks a .scribble file for `unpackProjectFile` (import.ts) off the main
// thread: the file's bytes come in as workerData; the checked file, or the
// reader's expected error, goes back as one message. Anything else crashes
// the worker and reaches the caller as an "error" event.
import { parentPort, workerData } from "node:worker_threads";
import { StoreError } from "./db/errors.ts";
import { readProjectFile, type UnpackReply } from "./import.ts";

let reply: UnpackReply;
try {
  reply = { file: readProjectFile(workerData as Uint8Array) };
} catch (error) {
  if (
    !(error instanceof StoreError) ||
    (error.code !== "bad_file" && error.code !== "unpacked_too_large")
  ) {
    throw error;
  }
  reply = { error: { code: error.code, message: error.message } };
}
// The icons' buffers move over instead of being copied.
const icons = "file" in reply ? [...reply.file.assets.values()] : [];
parentPort?.postMessage(
  reply,
  icons
    .filter((icon) => icon.byteOffset === 0 && icon.byteLength === icon.buffer.byteLength)
    .map((icon) => icon.buffer as ArrayBuffer),
);
