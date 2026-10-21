// Writes to a component's master document (`component:<id>`; components.ts)
// from a page: opened for the one write, flushed and closed (openDocument) —
// a page never keeps another document open. Writes to one component go one
// after another.
import { COMPONENT_TYPES } from "@shared/component-master";
import { META, PAGE_SCHEMA, SCHEMA_KEY } from "@shared/page-schema";
import * as Y from "yjs";
import { writeNodeFields } from "@/canvas/doc";
import { openDocument } from "./open-page";

const queues = new Map<string, Promise<unknown>>();

// Runs `write` after the component's earlier writes (whatever became of them).
function queued<T>(componentId: string, write: () => Promise<T>): Promise<T> {
  const next = (queues.get(componentId) ?? Promise.resolve()).catch(() => undefined).then(write);
  queues.set(componentId, next);
  void next.finally(() => {
    if (queues.get(componentId) === next) queues.delete(componentId);
  });
  return next;
}

async function withDocument(
  componentId: string,
  token: () => string,
  write: (doc: Y.Doc) => void,
): Promise<void> {
  const open = await openDocument(`component:${componentId}`, token);
  try {
    open.doc.transact(() => write(open.doc));
    await open.flush();
  } finally {
    open.close();
  }
}

// A new component's master: the block (components.ts masterNode) as the
// document's only node, the document marked with this page schema.
export function writeNewMaster(
  componentId: string,
  master: Record<string, unknown>,
  token: () => string,
): Promise<void> {
  return queued(componentId, () =>
    withDocument(componentId, token, (doc) => {
      doc.getMap(META).set(SCHEMA_KEY, PAGE_SCHEMA);
      // Its fields as they are (style flat, as the page stores them).
      const id = crypto.randomUUID();
      const fields = Object.entries(master).filter(([, value]) => value != null);
      doc.getMap<Y.Map<unknown>>("nodes").set(id, new Y.Map<unknown>(fields));
      doc.getArray<string>("order").push([id]);
    }),
  );
}

// The master's fields changed through an instance (`patch`: masterPatch;
// null deletes a field), written into its first block. Rejects when the
// document holds no block (nothing to change) or the write is not saved.
export function writeMasterPatch(
  componentId: string,
  patch: Record<string, unknown>,
  token: () => string,
): Promise<void> {
  return queued(componentId, () =>
    withDocument(componentId, token, (doc) => {
      const nodes = doc.getMap<Y.Map<unknown>>("nodes");
      const order = [...doc.getArray<string>("order").toArray(), ...nodes.keys()];
      const id = order.find((key) => COMPONENT_TYPES.has(String(nodes.get(key)?.get("type"))));
      if (!id) throw new Error("В компоненте нет блока");
      writeNodeFields(doc, id, patch);
    }),
  );
}
