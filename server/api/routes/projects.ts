import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { stream } from "hono/streaming";
import { MAX_PROJECT_FILE_BYTES, projectFileName } from "../../../shared/project-file.ts";
import { coverBodySchema, nameBodySchema, uuidSchema } from "../../../shared/schemas.ts";
import { StoreError } from "../../db/errors.ts";
import { ImportCancelled } from "../../db/import.ts";
import { ExportLimitError, exportBytes, exportLimits, packProjectFile } from "../../export.ts";
import { unpackProjectFile } from "../../import.ts";
import { DEFAULT_WORKERS, slots, type WorkerConfig, WorkerLimitError } from "../../worker.ts";
import { type Env, pathId, type RouteDeps, readBody, requireRole } from "../context.ts";
import { HttpError, notFound } from "../errors.ts";
import { parseInput } from "../validate.ts";

// A uuid from the query string; anything else names nothing (404).
function queryId(value: string): string {
  const result = uuidSchema.safeParse(value);
  if (!result.success) {
    throw notFound("page");
  }
  return result.data;
}

// What a request the client gave up on ends with (nobody reads it); not an
// error worth logging.
const cancelled = () => new HttpError(400, "cancelled", "the request was cancelled");

const MB = 1024 * 1024;

// An export that passed MAX_EXPORT_MB while it ran (export.ts): what it read
// as `bytes` (at least that much) against `limit`, as when its sizes are
// summed up first; a file past its own bound is reported without sizes (the
// client words those as pages and icons).
function exportLimitReached(error: ExportLimitError, maxExportMb: number): HttpError {
  if (error.part === "file") {
    return new HttpError(
      409,
      "export_limit",
      `the project file would be more than ${Math.floor(error.limit / MB)} MB`,
      { fileLimit: error.limit, fileBytes: error.bytes },
    );
  }
  return new HttpError(
    409,
    "export_limit",
    `the export would read at least ${Math.ceil(error.bytes / MB)} MB of pages and icons, more than ${maxExportMb} MB`,
    { limit: error.limit, bytes: error.bytes },
  );
}

// How long a built export may take to be sent before it is dropped (a
// client that stopped reading would hold its place for good): 256 MB at
// under 1 MB/s.
const EXPORT_SEND_TIMEOUT_MS = 5 * 60_000;

// A built file as a response body, a piece at a time (each let go once
// handed over), keeping the import/export place — `release`, called once —
// until it is all sent, the client is gone (`signal`) or EXPORT_SEND_TIMEOUT_MS
// passed: what the place bounds includes the files on their way out.
function sendFile(
  file: Uint8Array[],
  signal: AbortSignal,
  release: () => void,
): ReadableStream<Uint8Array> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    file.length = 0;
    release();
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (signal.aborted) {
        controller.error(new Error("the request was cancelled"));
        stop();
        return;
      }
      timer = setTimeout(() => {
        controller.error(new Error("the export was not taken in time"));
        stop();
      }, EXPORT_SEND_TIMEOUT_MS);
      timer.unref();
      signal.addEventListener("abort", stop, { once: true });
    },
    pull(controller) {
      const chunk = file.shift();
      if (chunk) {
        controller.enqueue(chunk);
      } else {
        controller.close();
        stop();
      }
    },
    cancel: stop,
  });
}

export function registerProjectRoutes(
  app: Hono<Env>,
  { store, notifier, workers = DEFAULT_WORKERS }: RouteDeps & { workers?: WorkerConfig },
) {
  // Imports and exports of project files share the process's memory: only
  // so many of them, whichever they are, run at once (server/worker.ts).
  const claimWorker = slots(workers.maxConcurrent);

  app.get("/api/me", (c) => c.json(c.get("user")));

  app.get("/api/projects", async (c) => c.json(await store.listProjects(c.get("user").id)));

  app.post("/api/projects", async (c) => {
    const name = parseInput(nameBodySchema, await readBody(c)).name;
    const { project } = await store.createProject(c.get("user").id, name);
    return c.json(project, 201);
  });

  app.get("/api/projects/:pid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    const project = await store.getProject(projectId, c.get("user").id);
    if (!project) {
      throw notFound("project");
    }
    return c.json(project);
  });

  app.patch("/api/projects/:pid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:rename");
    const name = parseInput(nameBodySchema, await readBody(c)).name;
    await store.renameProject(projectId, name);
    const project = await store.getProject(projectId, c.get("user").id);
    if (!project) {
      throw notFound("project");
    }
    return c.json(project);
  });

  app.put("/api/projects/:pid/cover", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:cover");
    const { frameId } = parseInput(coverBodySchema, await readBody(c));
    await store.setProjectCover(projectId, frameId);
    return c.body(null, 204);
  });

  // A new project from a .scribble file. The file is checked first, off the
  // main thread and within bounds (a broken one is a plain 400, one that
  // unpacks too big a 413); then the import runs in one transaction and the
  // response streams its progress as NDJSON lines, ending with the project
  // or an error. Closing the request cancels: while the file is read or
  // unpacked, the worker is ended and the place freed at once; during the
  // import, it rolls back. Only so many imports and exports run at once per
  // process; the next one gets a 429.
  app.post(
    "/api/projects/import",
    bodyLimit({
      maxSize: MAX_PROJECT_FILE_BYTES,
      onError: () => {
        throw new HttpError(413, "too_large", "project file is larger than 50 MB");
      },
    }),
    async (c) => {
      const user = c.get("user");
      const signal = c.req.raw.signal;
      const release = claimWorker();
      if (!release) {
        throw new HttpError(
          429,
          "busy",
          "too many project imports and exports at once, try again later",
        );
      }
      let streaming = false;
      try {
        const file = await unpackProjectFile(new Uint8Array(await c.req.arrayBuffer()), {
          heapMb: workers.heapMb,
          signal,
        });
        const name = parseInput(nameBodySchema, {
          name: c.req.query("name") ?? file.manifest.project.name,
        }).name;
        c.header("content-type", "application/x-ndjson; charset=utf-8");
        c.header("cache-control", "no-store");
        streaming = true;
        return stream(c, async (out) => {
          const send = (line: unknown) => out.write(`${JSON.stringify(line)}\n`);
          try {
            await send({ stage: "check" });
            const result = await store.importProject(
              user.id,
              file,
              name,
              (event) => void send(event),
              () => signal.aborted || out.aborted,
            );
            const project = await store.getProject(result.projectId, user.id);
            await send({ done: true, project, ...result });
          } catch (error) {
            if (error instanceof StoreError) {
              // Expected: e.g. a page too large to store, or the user owns
              // as many projects as they may.
              await send({
                error: {
                  code: error.code,
                  message: error.message,
                  ...(error.details && { details: error.details }),
                },
              });
            } else if (!(error instanceof ImportCancelled)) {
              console.error("project import failed", error);
              await send({
                error: { code: "import_failed", message: "the project was not created" },
              });
            }
          } finally {
            release();
          }
        });
      } catch (error) {
        // Gone while the file was sent or unpacked: nothing was created.
        if (signal.aborted) throw cancelled();
        throw error;
      } finally {
        if (!streaming) release();
      }
    },
  );

  app.get("/api/projects/:pid/export/summary", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:export");
    return c.json(await store.getExportSummary(projectId));
  });

  // The .scribble file. ?page=<id> exports one page; ?icons=0 / ?styles=0
  // leave the icons / project styles out. What it would read (stored page
  // documents and icons) is summed up first: past MAX_EXPORT_MB a 409
  // export_limit, nothing read. The file is built off the main thread from
  // pages and icons read a piece at a time, within bounds (past them a 503);
  // only so many imports and exports run at once per process (the next one
  // gets a 429), each keeping its place until its file is sent. Closing the
  // request ends the worker and frees the place at once. What is read and
  // built is held to MAX_EXPORT_MB again as it goes (the project may have
  // grown since it was summed up): past it, the worker is ended, the place
  // freed and the answer is the same 409 — always before the response
  // starts, as the file is sent only once it is complete.
  app.get("/api/projects/:pid/export", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:export");
    const page = c.req.query("page");
    const pageId = page === undefined ? undefined : queryId(page);
    const plan = await store.planExport(projectId, {
      pageId,
      icons: c.req.query("icons") !== "0",
      styles: c.req.query("styles") !== "0",
    });
    if (!plan) {
      throw notFound(page === undefined ? "project" : "page");
    }
    const limits = exportLimits(workers.maxExportMb);
    const bytes = exportBytes(plan);
    if (bytes > limits.read) {
      throw new HttpError(
        409,
        "export_limit",
        `the export would read ${Math.ceil(bytes / MB)} MB of pages and icons, more than ${workers.maxExportMb} MB`,
        { limit: limits.read, bytes },
      );
    }
    // HEAD (answered by GET handlers, the body dropped unread): whether it
    // would be refused, without building a file that would hold a place.
    if (c.req.method === "HEAD") {
      return c.body(null, 200, { "content-type": "application/zip", "cache-control": "no-store" });
    }
    const signal = c.req.raw.signal;
    const release = claimWorker();
    if (!release) {
      throw new HttpError(
        429,
        "busy",
        "too many project imports and exports at once, try again later",
      );
    }
    let sending = false;
    try {
      const file = await packProjectFile(plan, store.exportSource(projectId), {
        limits,
        heapMb: workers.heapMb,
        signal,
      }).catch((error: unknown) => {
        if (error instanceof ExportLimitError) throw exportLimitReached(error, workers.maxExportMb);
        if (!(error instanceof WorkerLimitError)) throw error;
        throw new HttpError(
          503,
          "export_too_large",
          `the project file took too much ${error.limit} to build`,
        );
      });
      const length = file.reduce((sum, chunk) => sum + chunk.length, 0);
      const name = projectFileName(plan.name);
      sending = true;
      return c.body(sendFile(file, signal, release), 200, {
        "content-type": "application/zip",
        "content-length": String(length),
        "content-disposition": `attachment; filename="project.scribble"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "cache-control": "no-store",
      });
    } catch (error) {
      if (signal.aborted) throw cancelled();
      throw error;
    } finally {
      if (!sending) release();
    }
  });

  app.delete("/api/projects/:pid", async (c) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "project:delete");
    notifier.closeDocuments(await store.deleteProject(projectId));
    return c.body(null, 204);
  });
}
