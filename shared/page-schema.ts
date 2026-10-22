// The page document's schema: which version of the page model a stored
// document follows (src/canvas/doc.ts has the layout: `nodes`, `order`),
// kept in the document itself as `meta.schema` (absent: 0, before versions
// were kept). When the model changes, a step is appended to PAGE_MIGRATIONS
// below and PAGE_SCHEMA follows it; documents are converted with
// `migratePage`:
// - the server converts a page when it loads it, before any client syncs
//   (server/collab.ts afterLoadDocument), and stores the result;
// - what reads a stored page without loading it (the export, the agent,
//   thumbnails: server/page-doc.ts `migratedNodes`) converts its own copy;
// - a .scribble file's pages carry their schema and are converted on import
//   (shared/project-file.ts), a copied selection on paste
//   (src/canvas/clipboard.ts);
// - a client that finds a page newer than its own PAGE_SCHEMA does not write
//   to it (useCollabDoc, openPageDoc).
//
// A conversion may run on two replicas of one document at once (two server
// instances loading it together); their changes then merge. So a step must
// give the same result from the same document wherever it runs: no random
// ids (`stableId` names what it makes after what it is made from), no
// clocks. What the merge can still produce — an id twice in the z-order when
// both replicas add the same node — the readers tolerate (the first wins).
import * as Y from "yjs";
import { componentsAreInstances } from "./component-master.ts";
import { legacyIntoContainers } from "./containers.ts";
import { tablesIntoDataModels } from "./datamodel.ts";
import { diagramScaleIntoRoom } from "./diagram-room.ts";
import { bundlesOntoLines } from "./page-bundles.ts";
import { referencesToLocal } from "./page-references.ts";
import { uuidV5 } from "./uuid-v5.ts";

export const META = "meta";
export const SCHEMA_KEY = "schema";
const NODES = "nodes";
const ORDER = "order";

// The origin of a conversion's transaction: not a client's message (the
// server stores it like any change of its own; undo managers do not track
// it).
export const MIGRATION_ORIGIN = "page-migration";

// The namespace of the ids conversions make (uuid-v5.ts). Never changed:
// replicas of different versions must make the same ids.
const STABLE_IDS = "0b6f3c1e-2f0d-5a5e-9c3b-5c7d1e2a4f60";

// What a step works with, inside the conversion's one transaction.
export interface MigrationContext {
  readonly doc: Y.Doc;
  // id → the node's fields (one Y.Map per node), and the z-order (last on
  // top), as src/canvas/doc.ts lays them out.
  readonly nodes: Y.Map<Y.Map<unknown>>;
  readonly order: Y.Array<string>;
  // Every node with its fields' map, in z-order (an id listed twice
  // counted once, nodes missing from the order last), read when called.
  list(): [string, Y.Map<unknown>][];
  // A node's fields as plain data (null: no such node).
  fields(id: string): Record<string, unknown> | null;
  // Writes these fields of a node (`undefined` deletes one); a value equal
  // to the stored one is not written again. Nothing for a missing node.
  write(id: string, patch: Record<string, unknown>): void;
  // A new node with these fields, in the z-order right above `below` (on
  // top when it is not there). A node that exists already is left as it is.
  add(id: string, fields: Record<string, unknown>, below?: string): void;
  // A node gone, with its every z-order entry.
  remove(id: string): void;
  // The id of something this step makes from `seed` (say `<frame id>/legend`):
  // the same on every replica, different for every step.
  stableId(seed: string): string;
}

export interface MigrationStep {
  // The schema the document follows after this step.
  to: number;
  // What it does, for logs and tests.
  name: string;
  run(context: MigrationContext): void;
}

// The steps from schema 0, in order, each raising the schema by one. A stage
// that changes the page model appends its step here (and its tests to
// page-schema.test.ts); PAGE_SCHEMA follows.
export const PAGE_MIGRATIONS: readonly MigrationStep[] = [
  {
    to: 1,
    name: "frames have no type",
    run({ list, write }) {
      for (const [id, node] of list()) {
        if (node.get("type") === "frame" && node.has("frameType")) {
          write(id, { frameType: undefined });
        }
      }
    },
  },
  {
    to: 2,
    name: "stamps and legends belong to their frame",
    run: sheetDecorIntoFrames,
  },
  {
    to: 3,
    // Nothing is converted: pages at this schema may hold containers, data
    // models and the cross-page references of an earlier draft, which old
    // clients would drop — they open such pages read-only. Steps 4+ convert.
    name: "a boundary for containers and data models",
    run() {},
  },
  {
    to: 4,
    name: "references stay within their page",
    run: referencesToLocal,
  },
  {
    to: 5,
    name: "tables become one data model per sheet",
    run: tablesIntoDataModels,
  },
  {
    to: 6,
    name: "bundles' links carry their bundle",
    run: bundlesOntoLines,
  },
  {
    to: 7,
    name: "nested frames, zones and lanes become containers",
    run: legacyIntoContainers,
  },
  {
    to: 8,
    // Nothing is converted: pages at this schema may hold component
    // instances (`componentRef`, src/canvas/components.ts), which step 4
    // strips and older clients draw as plain blocks — they open such pages
    // read-only.
    name: "components are instances again",
    run: componentsAreInstances,
  },
  {
    to: 9,
    name: "diagrams keep their natural size in a box of their own",
    run: diagramScaleIntoRoom,
  },
  {
    to: 10,
    // Nothing is converted: pages at this schema may hold text elements
    // (type "text", src/canvas/text-element.ts), which older clients would
    // read as rectangles and break on — they open such pages read-only.
    name: "a boundary for text elements",
    run() {},
  },
];

// Schema 2: the sheet's stamp and legend are no longer nodes of their own
// but fields of the frame they belong to (`stamp`, `legend`; src/canvas/
// stamp.ts, legend.ts), pinned to its bottom-left or bottom-right corner —
// the one whose half holds the old node's centre. They belong to the sheet:
// the node's frame, or the top-level frame holding it; one on the page goes
// to the top-level frame nearest to it, and with no frame at all it goes.
// The first per frame (in z-order) wins; every old node is removed.
const STAMP_TEXTS = ["title", "project", "version", "status", "date", "author", "approver"];

function sheetDecorIntoFrames({ list, write, remove }: MigrationContext): void {
  const nodes = list();
  const byId = new Map(nodes);
  const isFrame = (id: unknown): id is string =>
    typeof id === "string" && byId.get(id)?.get("type") === "frame";
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const box = (node: Y.Map<unknown>) => ({
    x: num(node.get("x")),
    y: num(node.get("y")),
    width: Math.max(0, num(node.get("width"))),
    height: Math.max(0, num(node.get("height"))),
  });
  // The top-level frame a frame is in (itself when on the page; a cycle
  // stops where it closes).
  const sheetOf = (frame: string): string => {
    const seen = new Set([frame]);
    let at = frame;
    for (let up = byId.get(at)?.get("parent"); isFrame(up) && !seen.has(up); ) {
      seen.add(up);
      at = up;
      up = byId.get(at)?.get("parent");
    }
    return at;
  };
  const sheets = nodes.flatMap(([id, node]) =>
    node.get("type") === "frame" && !isFrame(node.get("parent")) ? [id] : [],
  );
  // From a point to a frame's box (0 inside it).
  const distance = (p: { x: number; y: number }, frame: string) => {
    const b = box(byId.get(frame) as Y.Map<unknown>);
    const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.width));
    const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.height));
    return Math.hypot(dx, dy);
  };
  const taken = new Set<string>();
  for (const [id, node] of nodes) {
    const type = node.get("type");
    if (type !== "stamp" && type !== "legend") continue;
    // Read before it goes (a removed map reads empty).
    const b = box(node);
    const centre = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const parent = node.get("parent");
    const raw = node.get(type);
    remove(id);
    let host: string | null = isFrame(parent) ? sheetOf(parent) : null;
    if (!host) {
      let best = Number.POSITIVE_INFINITY;
      for (const sheet of sheets) {
        const d = distance(centre, sheet);
        if (d < best) {
          best = d;
          host = sheet;
        }
      }
    }
    const frame = host ? byId.get(host) : undefined;
    if (!host || !frame || taken.has(`${host}/${type}`) || frame.has(type)) continue;
    taken.add(`${host}/${type}`);
    const hostBox = box(frame);
    const corner = centre.x > hostBox.x + hostBox.width / 2 ? "right" : "left";
    const old = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    if (type === "stamp") {
      const stamp: Record<string, unknown> = { corner };
      if (old.line === true) stamp.line = true;
      for (const key of STAMP_TEXTS) {
        if (typeof old[key] === "string" && old[key]) stamp[key] = old[key];
      }
      write(host, { stamp });
    } else {
      write(host, {
        legend: {
          corner,
          ...(old.narrow === true && { view: "brief" }),
          ...(Array.isArray(old.hidden) && old.hidden.length > 0 && { hidden: [...old.hidden] }),
          ...(Array.isArray(old.rows) && { rows: [...old.rows] }),
        },
      });
    }
  }
}

// The schema this version of scribble reads and writes.
export const PAGE_SCHEMA: number = PAGE_MIGRATIONS.at(-1)?.to ?? 0;

// The schema a page document follows (0: none recorded).
export function pageSchema(doc: Y.Doc): number {
  const value = doc.getMap(META).get(SCHEMA_KEY);
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

// Saved by a newer scribble than this one: not to be written here.
export const isNewerPage = (doc: Y.Doc): boolean => pageSchema(doc) > PAGE_SCHEMA;

const same = (a: unknown, b: unknown) =>
  a === b ||
  (typeof a === "object" &&
    a !== null &&
    typeof b === "object" &&
    b !== null &&
    JSON.stringify(a) === JSON.stringify(b));

function context(doc: Y.Doc, step: number): MigrationContext {
  const nodes = doc.getMap<Y.Map<unknown>>(NODES);
  const order = doc.getArray<string>(ORDER);
  const map = (id: string) => {
    const node = nodes.get(id);
    return node instanceof Y.Map ? node : null;
  };
  return {
    doc,
    nodes,
    order,
    list() {
      const seen = new Set<string>();
      const listed: [string, Y.Map<unknown>][] = [];
      for (const id of [...order.toArray(), ...nodes.keys()]) {
        const node = map(id);
        if (node && !seen.has(id)) {
          seen.add(id);
          listed.push([id, node]);
        }
      }
      return listed;
    },
    fields(id) {
      return map(id)?.toJSON() ?? null;
    },
    write(id, patch) {
      const node = map(id);
      if (!node) return;
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) {
          if (node.has(key)) node.delete(key);
        } else if (!same(node.get(key), value)) {
          node.set(key, value);
        }
      }
    },
    add(id, fields, below) {
      if (nodes.has(id)) return;
      const node = new Y.Map<unknown>();
      for (const [key, value] of Object.entries(fields)) {
        if (value !== undefined) node.set(key, value);
      }
      nodes.set(id, node);
      const at = below === undefined ? -1 : order.toArray().indexOf(below);
      order.insert(at === -1 ? order.length : at + 1, [id]);
    },
    remove(id) {
      nodes.delete(id);
      const ids = order.toArray();
      for (let at = ids.length - 1; at >= 0; at--) {
        if (ids[at] === id) order.delete(at, 1);
      }
    },
    stableId: (seed) => uuidV5(`${step}/${seed}`, STABLE_IDS),
  };
}

export interface MigrateOptions {
  // The steps (PAGE_MIGRATIONS; tests give their own).
  steps?: readonly MigrationStep[];
  // The document is a throwaway copy nothing else holds (one decoded from a
  // stored state to be read, a file's page): converted in place. Otherwise
  // the steps run on a copy first and what they changed is applied to the
  // document after — a step that throws then leaves it as it was (Yjs keeps
  // what a transaction did before it threw, and a live document would be
  // stored and sent so).
  scratch?: boolean;
}

// Runs the steps after the document's schema, in order, then records the
// schema reached, in one transaction on `doc`.
function runSteps(doc: Y.Doc, from: number, steps: readonly MigrationStep[], origin: unknown) {
  doc.transact(() => {
    for (const step of steps) {
      if (step.to > from) step.run(context(doc, step.to));
    }
    doc.getMap(META).set(SCHEMA_KEY, steps.at(-1)?.to ?? 0);
  }, origin);
}

// Brings the page document up to PAGE_SCHEMA (the last of the steps): the
// steps after its schema run in order, and the schema reached is recorded,
// all in one transaction on the document (origin MIGRATION_ORIGIN). Returns
// whether it did anything: nothing for a document at that schema already,
// or at a newer one (saved by a newer scribble: left as it is). Throws what
// a step throws (the document unchanged unless `scratch`).
export function migratePage(
  doc: Y.Doc,
  { steps = PAGE_MIGRATIONS, scratch = false }: MigrateOptions = {},
): boolean {
  const from = pageSchema(doc);
  if (from >= (steps.at(-1)?.to ?? 0)) return false;
  if (scratch) {
    runSteps(doc, from, steps, MIGRATION_ORIGIN);
    return true;
  }
  const copy = new Y.Doc();
  try {
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    // Exactly what the steps changed (not what the copy holds besides, such
    // as changes waiting for missing ones).
    const changes: Uint8Array[] = [];
    copy.on("update", (update: Uint8Array) => changes.push(update));
    runSteps(copy, from, steps, null);
    Y.applyUpdate(doc, Y.mergeUpdates(changes), MIGRATION_ORIGIN);
  } finally {
    copy.destroy();
  }
  return true;
}
