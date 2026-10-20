import type * as Y from "yjs";
import type { OpenPage } from "@/collab/open-page";
import { observeNodes } from "./doc";
import type { ProjectSources, SourceDocument } from "./project-sources";

type Entry = {
  id: string;
  name: string;
  kind: "page" | "component";
  connection?: OpenPage;
  stop?: () => void;
  abort: AbortController;
  loading?: boolean;
  failed?: boolean;
};
export type SourceOpener = (
  name: `page:${string}` | `component:${string}`,
  signal: AbortSignal,
) => Promise<OpenPage>;

// Connections survive registry refreshes and renames. This matters to undo:
// a project action's undo managers remain attached to the same Yjs documents.
export class ProjectSourcePool {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private active = 0;
  private disposed = false;
  private currentName = "Страница";
  private snapshot: { sources: ProjectSources; error: string | null };
  private stopOwn: () => void;
  private readonly current: { id: string; doc: Y.Doc };
  private readonly open: SourceOpener;
  constructor(current: { id: string; doc: Y.Doc }, open: SourceOpener) {
    this.current = current;
    this.open = open;
    this.snapshot = {
      sources: { pages: [{ ...current, name: this.currentName }], components: [] },
      error: null,
    };
    this.stopOwn = observeNodes(current.doc, () => this.publish());
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = () => this.snapshot;

  reconcile(
    pages: readonly { id: string; name: string }[],
    components: readonly { id: string; name: string }[],
  ): void {
    if (this.disposed) return;
    this.currentName = pages.find((page) => page.id === this.current.id)?.name ?? this.currentName;
    const wanted = new Map<string, { id: string; name: string; kind: "page" | "component" }>([
      ...pages
        .filter((page) => page.id !== this.current.id)
        .map((page) => [`page:${page.id}`, { ...page, kind: "page" as const }] as const),
      ...components.map(
        (component) =>
          [`component:${component.id}`, { ...component, kind: "component" as const }] as const,
      ),
    ]);
    for (const [key, entry] of this.entries)
      if (!wanted.has(key)) {
        this.release(entry);
        this.entries.delete(key);
      }
    for (const [key, item] of wanted) {
      const entry = this.entries.get(key);
      if (entry) entry.name = item.name;
      else this.entries.set(key, { ...item, abort: new AbortController() });
    }
    this.publish();
    this.pump();
  }
  retry = () => {
    for (const entry of this.entries.values()) entry.failed = false;
    this.publish();
    this.pump();
  };
  private release(entry: Entry) {
    entry.abort.abort();
    entry.stop?.();
    entry.connection?.close();
  }
  private publish() {
    if (this.disposed) return;
    const pages: SourceDocument[] = [{ ...this.current, name: this.currentName }];
    const components: SourceDocument[] = [];
    for (const entry of this.entries.values())
      if (entry.connection)
        (entry.kind === "page" ? pages : components).push({
          id: entry.id,
          name: entry.name,
          doc: entry.connection.doc,
        });
    this.snapshot = {
      sources: { pages, components },
      error: [...this.entries.values()].some((entry) => entry.failed)
        ? "Не все источники проекта загрузились. Существующие ссылки сохраняются."
        : null,
    };
    for (const listener of this.listeners) listener();
  }
  private pump() {
    if (this.disposed) return;
    for (const entry of this.entries.values()) {
      if (this.active >= 4) break;
      if (entry.connection || entry.loading || entry.failed) continue;
      entry.loading = true;
      this.active++;
      void this.open(`${entry.kind}:${entry.id}`, entry.abort.signal)
        .then((connection) => {
          if (this.disposed || entry.abort.signal.aborted) {
            connection.close();
            return;
          }
          entry.connection = connection;
          entry.stop = observeNodes(connection.doc, () => this.publish());
        })
        .catch(() => {
          if (!entry.abort.signal.aborted) entry.failed = true;
        })
        .finally(() => {
          entry.loading = false;
          this.active--;
          this.publish();
          this.pump();
        });
    }
  }
  close() {
    this.disposed = true;
    this.stopOwn();
    for (const entry of this.entries.values()) this.release(entry);
    this.entries.clear();
    this.listeners.clear();
  }
}

// Export has its own finite read-only lifetime. Wait for every source before
// rendering so an unopened page and a component master are equally up to date.
export async function openSourceSet(
  pages: readonly { id: string; name: string }[],
  components: readonly { id: string; name: string }[],
  open: SourceOpener,
  signal?: AbortSignal,
): Promise<{ sources: ProjectSources; close(): void }> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const connections: OpenPage[] = [];
  const sources: { pages: SourceDocument[]; components: SourceDocument[] } = {
    pages: [],
    components: [],
  };
  const close = () => {
    controller.abort();
    signal?.removeEventListener("abort", abort);
    for (const connection of connections) connection.close();
  };
  const jobs = [
    ...pages.map((page) => ({ ...page, kind: "page" as const })),
    ...components.map((component) => ({ ...component, kind: "component" as const })),
  ];
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      controller.signal.throwIfAborted();
      const connection = await open(`${job.kind}:${job.id}`, controller.signal);
      connections.push(connection);
      sources[job.kind === "page" ? "pages" : "components"].push({
        id: job.id,
        name: job.name,
        doc: connection.doc,
      });
    }
  };
  const results = await Promise.allSettled(
    Array.from({ length: Math.min(4, jobs.length) }, worker),
  );
  const failed = results.find((result) => result.status === "rejected");
  if (failed?.status === "rejected" || signal?.aborted) {
    close();
    throw failed?.status === "rejected" ? failed.reason : signal?.reason;
  }
  return { sources, close };
}
