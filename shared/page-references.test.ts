import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { pageDoc, pageNodes } from "./page-doc.ts";
import { referencesToLocal } from "./page-references.ts";
import { type MigrationStep, migratePage, PAGE_MIGRATIONS, pageSchema } from "./page-schema.ts";
import type { RawNode } from "./preview.ts";

// The registry as it stands, with this conversion appended after it (the
// lead registers it in order when merging).
const STEP: MigrationStep = {
  to: PAGE_MIGRATIONS.length + 1,
  name: "references stay within their page",
  run: referencesToLocal,
};
const STEPS = [...PAGE_MIGRATIONS, STEP];
const LAST = STEP.to;

const block = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "shape",
  kind: "service",
  x: 0,
  y: 0,
  width: 128,
  height: 80,
  text: id,
  ...extra,
});
const sequence = (participants: Record<string, unknown>[]) => ({
  id: "seq",
  type: "sequence",
  x: 0,
  y: 200,
  width: 600,
  height: 400,
  sequence: {
    participants,
    items: [{ type: "message", id: "m", from: "p1", to: "p2", text: "GET", kind: "sync" }],
  },
});

const converted = (nodes: RawNode[], schema: number) => {
  const doc = pageDoc(nodes, schema);
  expect(migratePage(doc, { steps: STEPS })).toBe(true);
  expect(pageSchema(doc)).toBe(LAST);
  return Object.fromEntries(pageNodes(doc).map((node) => [node.id, node]));
};

function replica(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}

// A page as the cross-page version saved it (schema 3).
const crossPage = (): RawNode[] => [
  block("api", { text: "Orders API" }),
  // A reference to this page's block, with the page cached by that version.
  block("alias", { ref: "api", refPage: "this-page", text: "Orders API" }),
  // A reference to another page's block: what it showed is in its fields.
  block("remote", {
    type: "shape",
    kind: "database",
    ref: "elsewhere",
    refPage: "other-page",
    text: "Billing DB",
    icons: ["icon-1"],
    iconLooks: { "icon-1": { badge: "circle" } },
  }),
  // A component instance, as inserted from the palette.
  block("instance", { componentRef: "component-1", text: "Kafka", kind: "queue" }),
  // Made local by that version on a deletion: only the cache is left.
  block("orphan", { lostRef: "deleted", text: "Gateway" }),
  sequence([
    { id: "p1", name: "Orders API", kind: "service", tone: "blue", ref: "api", refPage: "this" },
    {
      id: "p2",
      name: "Billing DB",
      kind: "database",
      tone: "green",
      ref: "elsewhere",
      refPage: "other-page",
      icons: ["icon-1"],
    },
    { id: "p3", name: "Auth", kind: "service", tone: "violet", lostRef: "deleted" },
  ]),
];

describe("referencesToLocal", () => {
  it("makes references to other pages and component instances local copies", () => {
    const nodes = converted(crossPage(), 3);
    expect(nodes.alias).toEqual(block("alias", { ref: "api", text: "Orders API" }));
    expect(nodes.remote).toEqual(
      block("remote", {
        kind: "database",
        text: "Billing DB",
        icons: ["icon-1"],
        iconLooks: { "icon-1": { badge: "circle" } },
      }),
    );
    expect(nodes.instance).toEqual(block("instance", { text: "Kafka", kind: "queue" }));
    expect(nodes.orphan).toEqual(block("orphan", { text: "Gateway" }));
    expect(nodes.seq?.sequence).toEqual({
      participants: [
        { id: "p1", name: "Orders API", kind: "service", tone: "blue", ref: "api" },
        { id: "p2", name: "Billing DB", kind: "database", tone: "green", icons: ["icon-1"] },
        { id: "p3", name: "Auth", kind: "service", tone: "violet" },
      ],
      items: [{ type: "message", id: "m", from: "p1", to: "p2", text: "GET", kind: "sync" }],
    });
  });

  it("takes pages of older versions too: only references to missing blocks go", () => {
    const nodes = converted(
      [
        block("api"),
        block("alias", { ref: "api" }),
        block("stale", { ref: "gone", text: "Своё" }),
        sequence([
          { id: "p1", name: "API", kind: "service", tone: "blue", ref: "api" },
          { id: "p2", name: "DB", kind: "database", tone: "green", ref: "gone" },
        ]),
      ],
      0,
    );
    expect(nodes.alias?.ref).toBe("api");
    expect(nodes.stale).toEqual(block("stale", { text: "Своё" }));
    const stored = nodes.seq?.sequence as { participants: Record<string, unknown>[] } | undefined;
    const participants = stored?.participants ?? [];
    expect(participants.map((participant) => participant.ref)).toEqual(["api", undefined]);
    expect(participants[1]).toEqual({ id: "p2", name: "DB", kind: "database", tone: "green" });
  });

  it("leaves a page without such references as it is", () => {
    const nodes = [block("api"), block("alias", { ref: "api" }), sequence([])];
    const doc = pageDoc(nodes, 3);
    const changes: unknown[] = [];
    doc.getMap("nodes").observeDeep((events) => changes.push(...events));
    migratePage(doc, { steps: STEPS });
    expect(changes).toEqual([]);
    expect(pageNodes(doc)).toEqual(nodes);
  });

  it("changes nothing when run a second time", () => {
    const doc = pageDoc(crossPage(), 3);
    migratePage(doc, { steps: STEPS });
    const once = pageNodes(doc);
    const changes: unknown[] = [];
    doc.getMap("nodes").observeDeep((events) => changes.push(...events));
    migratePage(doc, { steps: [...STEPS, { ...STEP, to: LAST + 1 }] });
    expect(pageSchema(doc)).toBe(LAST + 1);
    expect(changes).toEqual([]);
    expect(pageNodes(doc)).toEqual(once);
  });

  it("gives the same page on two replicas converting at once", () => {
    const stored = pageDoc(crossPage(), 3);
    const single = replica(stored);
    migratePage(single, { steps: STEPS });
    const [a, b] = [replica(stored), replica(stored)];
    migratePage(a, { steps: STEPS });
    migratePage(b, { steps: STEPS });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(pageNodes(a)).toEqual(pageNodes(b));
    expect(pageNodes(a)).toEqual(pageNodes(single));
    expect(migratePage(a, { steps: STEPS })).toBe(false);
  });
});
