import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  CONTAINER_GAP,
  CONTAINER_HEADER,
  CONTAINER_PADDING,
  containerColor,
  legacyIntoContainers,
  MIN_ROW_HEIGHT,
  ZONE_COLORS,
} from "./containers.ts";
import { pageDoc, pageNodes } from "./page-doc.ts";
import { type MigrationStep, migratePage } from "./page-schema.ts";
import type { RawNode } from "./preview.ts";

const STEPS: MigrationStep[] = [{ to: 1, name: "containers", run: legacyIntoContainers }];

const frame = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "frame",
  x: 0,
  y: 0,
  width: 1000,
  height: 800,
  text: id,
  ...extra,
});
const block = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "rect",
  x: 16,
  y: 16,
  width: 96,
  height: 48,
  text: id,
  ...extra,
});
const line = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "line",
  x1: 0,
  y1: 0,
  x2: 100,
  y2: 0,
  text: "",
  ...extra,
});
const zone = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "zone",
  x: 100,
  y: 100,
  width: 400,
  height: 300,
  text: "",
  zone: { kind: "dmz" },
  ...extra,
});

// A page as stored before schemas, converted by this step alone.
function convert(nodes: RawNode[]): Y.Doc {
  const doc = pageDoc(nodes, 0);
  migratePage(doc, { steps: STEPS });
  return doc;
}

const byId = (doc: Y.Doc): Record<string, RawNode> =>
  Object.fromEntries(pageNodes(doc).map((node) => [String(node.id), node]));

const settingsOf = (node: RawNode | undefined) => node?.container as Record<string, unknown>;

// The step run again on a converted page, as a later schema would.
function again(doc: Y.Doc): void {
  migratePage(doc, { steps: [...STEPS, { to: 2, name: "again", run: legacyIntoContainers }] });
}

function replica(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}

function merge(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

describe("frames in frames", () => {
  it("become free containers with their name, colour, fill and border", () => {
    const doc = convert([
      frame("sheet"),
      frame("inner", {
        parent: "sheet",
        x: 40,
        y: 40,
        width: 300,
        height: 200,
        text: "Платёжный контур",
        strokeColor: "#de8a84",
        strokeStyle: "dashed",
        fillStyle: "solid",
        clip: true,
        format: "a4",
        orientation: "portrait",
        sheetBounds: true,
        printMargins: 10,
        agentCreated: true,
      }),
      block("a", { parent: "inner", x: 60, y: 80 }),
    ]);
    const nodes = byId(doc);
    expect(nodes.sheet).toEqual(frame("sheet"));
    expect(nodes.inner).toMatchObject({
      type: "container",
      parent: "sheet",
      text: "Платёжный контур",
      x: 40,
      width: 300,
    });
    expect(settingsOf(nodes.inner)).toEqual({
      layout: "free",
      treemapWeight: "blocks",
      showWeight: false,
      weight: 1,
      zone: "none",
      encryption: { on: false, protocol: "TLS", lockMarks: true },
      border: "dashed",
      cornerLabel: true,
      color: "#de8a84",
      ownColor: true,
      fill: true,
    });
    for (const key of ["clip", "format", "orientation", "sheetBounds", "printMargins"]) {
      expect(nodes.inner, key).not.toHaveProperty(key);
    }
    expect(nodes.inner).not.toHaveProperty("agentCreated");
    expect(nodes.a?.parent).toBe("inner");
  });

  it("map colours and borders: ink, translucent, none, an unknown style", () => {
    const doc = convert([
      frame("sheet"),
      frame("ink", { parent: "sheet", strokeColor: "ink", strokeStyle: "dotted" }),
      frame("alpha", { parent: "sheet", strokeColor: "#7FA0DA80", fillStyle: "none" }),
      frame("bare", { parent: "sheet", strokeColor: "nonsense", strokeStyle: "none" }),
      frame("paper", { parent: "sheet", strokeColor: "paper" }),
    ]);
    const nodes = byId(doc);
    expect(settingsOf(nodes.ink)).toMatchObject({
      color: "#28211d",
      ownColor: true,
      border: "solid",
      fill: true,
    });
    expect(settingsOf(nodes.alpha)).toMatchObject({
      color: "#7fa0da",
      ownColor: true,
      fill: false,
    });
    expect(settingsOf(nodes.bare)).toMatchObject({
      color: containerColor(null),
      ownColor: false,
      border: "none",
    });
    expect(settingsOf(nodes.paper)).toMatchObject({ color: "#ffffff", ownColor: true });
  });

  it("send a diagram to the sheet and drop a frame that held nothing else", () => {
    const doc = convert([
      frame("sheet"),
      frame("seqFrame", { parent: "sheet", x: 40, y: 40, width: 500, height: 400 }),
      { id: "seq", type: "sequence", x: 60, y: 80, width: 440, height: 300, parent: "seqFrame" },
      frame("mixed", { parent: "sheet", x: 600, y: 40, width: 300, height: 400 }),
      { id: "map", type: "mindmap", x: 620, y: 80, width: 200, height: 100, parent: "mixed" },
      block("kept", { parent: "mixed", x: 620, y: 300 }),
    ]);
    const nodes = byId(doc);
    expect(nodes.seqFrame).toBeUndefined();
    expect(nodes.seq).toMatchObject({ type: "sequence", parent: "sheet", x: 60, y: 80 });
    expect(nodes.mixed).toMatchObject({ type: "container", parent: "sheet" });
    expect(nodes.map?.parent).toBe("sheet");
    expect(nodes.kept?.parent).toBe("mixed");
  });

  it("send a deep diagram to its sheet and keep a frame holding a frame", () => {
    const doc = convert([
      frame("sheet"),
      frame("outer", { parent: "sheet" }),
      frame("inner", { parent: "outer" }),
      { id: "er", type: "datamodel", x: 60, y: 80, width: 440, height: 300, parent: "inner" },
    ]);
    const nodes = byId(doc);
    expect(nodes.er?.parent).toBe("sheet");
    expect(nodes.inner).toBeUndefined();
    // It held a frame, not a diagram: an (empty) container stays.
    expect(nodes.outer).toMatchObject({ type: "container", parent: "sheet" });
  });

  it("flatten a chain deeper than four containers to the fourth level", () => {
    const chain = ["c1", "c2", "c3", "c4", "c5", "c6"];
    const doc = convert([
      frame("sheet"),
      ...chain.map((id, i) => frame(id, { parent: i === 0 ? "sheet" : chain[i - 1] })),
      block("deep", { parent: "c6" }),
    ]);
    const nodes = byId(doc);
    expect(chain.map((id) => nodes[id]?.parent)).toEqual(["sheet", "c1", "c2", "c3", "c3", "c3"]);
    expect(nodes.deep?.parent).toBe("c6");
    for (const id of chain) expect(nodes[id]?.type).toBe("container");
  });

  it("take a frame out of a container, and keep page-level frames as they are", () => {
    const doc = convert([
      frame("sheet"),
      {
        id: "box",
        type: "container",
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        parent: "sheet",
        text: "Контейнер",
        container: { layout: "free", zone: "none", color: "#8b8494" },
      },
      block("in", { parent: "box" }),
      frame("stray", { parent: "box" }),
    ]);
    const nodes = byId(doc);
    expect(nodes.stray).toEqual(frame("stray"));
    expect(nodes.box).toMatchObject({
      type: "container",
      parent: "sheet",
      container: { layout: "free", zone: "none", color: "#8b8494" },
    });
    expect(nodes.in?.parent).toBe("box");
  });

  it("break parent loops: walking up from the first, the one closing it drops its parent", () => {
    const doc = convert([frame("a", { parent: "b" }), frame("b", { parent: "a" })]);
    const nodes = byId(doc);
    expect(nodes.b).toEqual(frame("b"));
    expect(nodes.a).toMatchObject({ type: "container", parent: "b" });
  });
});

describe("zones", () => {
  it("become containers with their zone, encryption and the blocks inside", () => {
    const doc = convert([
      frame("sheet"),
      zone("dmz", { parent: "sheet", text: "Периметр" }),
      block("in", { parent: "sheet", x: 200, y: 200 }),
      // Its centre outside, though it overlaps the zone.
      block("edge", { parent: "sheet", x: 460, y: 200 }),
      // On another level.
      block("page", { x: 200, y: 260 }),
      block("outside", { parent: "sheet", x: 700, y: 700 }),
    ]);
    const nodes = byId(doc);
    expect(nodes.dmz).toMatchObject({ type: "container", parent: "sheet", text: "Периметр" });
    expect(nodes.dmz).not.toHaveProperty("zone");
    expect(settingsOf(nodes.dmz)).toEqual({
      layout: "free",
      treemapWeight: "blocks",
      showWeight: false,
      weight: 1,
      zone: "dmz",
      encryption: { on: true, protocol: "TLS", lockMarks: true },
      border: "dashed",
      cornerLabel: true,
      color: ZONE_COLORS.dmz,
      ownColor: false,
      fill: true,
    });
    expect(nodes.in?.parent).toBe("dmz");
    expect(nodes.edge?.parent).toBe("sheet");
    expect(nodes.page?.parent).toBeUndefined();
    expect(nodes.outside?.parent).toBe("sheet");
  });

  it("are named after their kind when unnamed; locks off turn encryption off", () => {
    const doc = convert([
      zone("net", { zone: { kind: "internet", locks: false } }),
      zone("odd", { x: 600, zone: { kind: "nonsense" } }),
    ]);
    const nodes = byId(doc);
    expect(nodes.net).toMatchObject({ text: "Интернет" });
    expect(settingsOf(nodes.net)).toMatchObject({
      zone: "internet",
      encryption: { on: false },
      color: ZONE_COLORS.internet,
    });
    expect(nodes.odd).toMatchObject({ text: "Внутренний контур" });
    expect(settingsOf(nodes.odd)).toMatchObject({ zone: "internal", encryption: { on: true } });
  });

  it("speak mTLS when a line crossing the boundary says so", () => {
    const nodes = (lines: RawNode[]) =>
      byId(
        convert([
          zone("z"),
          block("in", { x: 200, y: 200 }),
          block("out", { x: 700, y: 200 }),
          ...lines,
        ]),
      );
    // Bound ends count from their blocks' centres, whatever is stored.
    const bound = line("l", {
      text: "gRPC · mTLS",
      startBinding: { nodeId: "in", side: null },
      endBinding: { nodeId: "out", side: null },
    });
    expect(settingsOf(nodes([bound]).z)).toMatchObject({ encryption: { protocol: "mTLS" } });
    // Passing straight through it.
    const through = line("l", { x1: 0, y1: 250, x2: 900, y2: 250, text: "mtls" });
    expect(settingsOf(nodes([through]).z)).toMatchObject({ encryption: { protocol: "mTLS" } });
    // Wholly inside, or wholly outside: not crossing.
    const within = line("l", { x1: 150, y1: 150, x2: 450, y2: 350, text: "mTLS" });
    const away = line("l", { x1: 0, y1: 0, x2: 900, y2: 50, text: "mTLS" });
    expect(settingsOf(nodes([within, away]).z)).toMatchObject({ encryption: { protocol: "TLS" } });
    // A bend that takes it across.
    const bent = line("l", {
      x1: 0,
      y1: 0,
      x2: 900,
      y2: 0,
      points: [{ x: 300, y: 200 }],
      text: "mTLS",
    });
    expect(settingsOf(nodes([bent]).z)).toMatchObject({ encryption: { protocol: "mTLS" } });
    const plain = line("l", { x1: 0, y1: 250, x2: 900, y2: 250, text: "HTTPS" });
    expect(settingsOf(nodes([plain]).z)).toMatchObject({ encryption: { protocol: "TLS" } });
  });

  it("nest by area: a block goes to the innermost zone, a zone into a bigger one", () => {
    const doc = convert([
      zone("big", { x: 0, y: 0, width: 800, height: 600, zone: { kind: "internal" } }),
      zone("small", { x: 100, y: 100, width: 300, height: 200 }),
      block("deep", { x: 200, y: 160 }),
      block("shallow", { x: 600, y: 400 }),
      // Overlapping halves: neither holds the other.
      zone("left", { x: 1000, y: 0, width: 400, height: 400 }),
      zone("right", { x: 1200, y: 0, width: 400, height: 400 }),
    ]);
    const nodes = byId(doc);
    expect(nodes.small?.parent).toBe("big");
    expect(nodes.deep?.parent).toBe("small");
    expect(nodes.shallow?.parent).toBe("big");
    expect(nodes.big?.parent).toBeUndefined();
    expect(nodes.left?.parent).toBeUndefined();
    expect(nodes.right?.parent).toBeUndefined();
  });
});

describe("lanes", () => {
  const lanes = (extra: Record<string, unknown> = {}) => ({
    id: "lanes",
    type: "lanes",
    x: 100,
    y: 100,
    width: 800,
    height: 400,
    parent: "sheet",
    text: "",
    lanes: {
      items: [
        { id: "a", title: "Клиент", size: 1 },
        { id: "b", title: "Order API", subtitle: "команда заказов", size: 2 },
        { id: "c", title: "", size: 1 },
      ],
    },
    ...extra,
  });

  it("become rows with a container per lane, stacked as the canvas lays them out", () => {
    const doc = convert([
      frame("sheet", { width: 2000, height: 2000 }),
      lanes(),
      block("first", { parent: "sheet", x: 300, y: 120 }),
      block("second", { parent: "sheet", x: 300, y: 300 }),
      block("third", { parent: "sheet", x: 300, y: 440 }),
      block("outside", { parent: "sheet", x: 1200, y: 300 }),
      block("elsewhere", { x: 300, y: 300 }),
    ]);
    const nodes = pageNodes(doc);
    const ids = nodes.map((node) => node.id);
    const rows = nodes.filter((node) => node.parent === "lanes" && node.type === "container");
    expect(rows).toHaveLength(3);
    // Right above the lanes, in their order.
    expect(ids.slice(1, 5)).toEqual(["lanes", ...rows.map((row) => row.id)]);
    const container = byId(doc).lanes;
    const heights = [100, 200, 100];
    expect(container).toMatchObject({
      type: "container",
      text: "Дорожки",
      parent: "sheet",
      x: 100 - CONTAINER_PADDING,
      y: 100 - CONTAINER_HEADER,
      width: 800 + 2 * CONTAINER_PADDING,
      height: CONTAINER_HEADER + 400 + 2 * CONTAINER_GAP + CONTAINER_PADDING,
    });
    expect(container).not.toHaveProperty("lanes");
    expect(settingsOf(container)).toMatchObject({ layout: "rows", zone: "none" });
    let y = 100;
    rows.forEach((row, i) => {
      expect(row).toMatchObject({ x: 100, y, width: 800, height: heights[i] });
      y += (heights[i] as number) + CONTAINER_GAP;
    });
    expect(rows.map((row) => row.text)).toEqual([
      "Клиент",
      "Order API · команда заказов",
      "Дорожка 3",
    ]);
    expect(settingsOf(rows[0])).toMatchObject({ layout: "free", border: "solid", ownColor: false });
    const parents = byId(doc);
    expect(parents.first?.parent).toBe(rows[0]?.id);
    expect(parents.second?.parent).toBe(rows[1]?.id);
    expect(parents.third?.parent).toBe(rows[2]?.id);
    expect(parents.outside?.parent).toBe("sheet");
    expect(parents.elsewhere?.parent).toBeUndefined();
  });

  it("name what they make the same on every page", () => {
    const ids = (doc: Y.Doc) =>
      pageNodes(doc)
        .filter((node) => node.parent === "lanes")
        .map((node) => node.id);
    const one = convert([frame("sheet"), lanes()]);
    const other = convert([frame("sheet"), lanes(), block("x", { parent: "sheet" })]);
    expect(ids(one)).toEqual(ids(other));
    expect(new Set(ids(one)).size).toBe(3);
  });

  it("keep short lanes tall enough for their names", () => {
    const doc = convert([
      lanes({
        parent: undefined,
        height: 100,
        lanes: {
          items: [
            { id: "a", title: "A", size: 1 },
            { id: "b", title: "B", size: 3 },
          ],
        },
      }),
    ]);
    const rows = pageNodes(doc).filter((node) => node.parent === "lanes");
    expect(rows.map((row) => row.height)).toEqual([MIN_ROW_HEIGHT, 75]);
    expect(rows[1]?.y).toBe(100 + MIN_ROW_HEIGHT + CONTAINER_GAP);
  });

  it("as columns become a free container with the columns in place", () => {
    const doc = convert([
      lanes({
        parent: undefined,
        lanes: {
          vertical: true,
          items: [
            { id: "a", title: "Один", size: 1 },
            { id: "b", title: "Два", size: 3 },
          ],
        },
      }),
      block("right", { x: 600, y: 300 }),
    ]);
    const nodes = byId(doc);
    expect(nodes.lanes).toMatchObject({
      x: 100 - CONTAINER_PADDING,
      y: 100 - CONTAINER_HEADER,
      width: 800 + 2 * CONTAINER_PADDING,
      height: 400 + CONTAINER_HEADER + CONTAINER_PADDING,
    });
    expect(settingsOf(nodes.lanes)).toMatchObject({ layout: "free" });
    const columns = pageNodes(doc).filter((node) => node.parent === "lanes");
    expect(columns).toMatchObject([
      { x: 100, y: 100, width: 200, height: 400, text: "Один" },
      { x: 300, y: 100, width: 600, height: 400, text: "Два" },
    ]);
    expect(nodes.right?.parent).toBe(columns[1]?.id);
  });

  it("read malformed lanes as one lane", () => {
    const doc = convert([lanes({ parent: undefined, lanes: { items: "nope" } })]);
    const rows = pageNodes(doc).filter((node) => node.parent === "lanes");
    expect(rows).toMatchObject([{ text: "Дорожка 1", x: 100, y: 100, width: 800, height: 400 }]);
  });

  it("go into a zone holding them, which keeps the blocks in their lanes", () => {
    const doc = convert([
      zone("z", { x: 0, y: 0, width: 1200, height: 800, zone: { kind: "internal" } }),
      lanes({ parent: undefined }),
      block("inLane", { x: 300, y: 120 }),
      block("inZone", { x: 1000, y: 700 }),
    ]);
    const nodes = byId(doc);
    expect(nodes.lanes?.parent).toBe("z");
    expect(nodes.inZone?.parent).toBe("z");
    expect(nodes[String(nodes.inLane?.parent)]?.parent).toBe("lanes");
  });
});

describe("the step as a whole", () => {
  const page = (): RawNode[] => [
    frame("sheet", { width: 2000, height: 2000 }),
    frame("inner", { parent: "sheet", x: 1200, y: 100, width: 400, height: 300 }),
    block("innerBlock", { parent: "inner", x: 1250, y: 150 }),
    zone("dmz", { parent: "sheet", x: 100, y: 1000 }),
    block("guarded", { parent: "sheet", x: 200, y: 1100 }),
    {
      id: "lanes",
      type: "lanes",
      x: 100,
      y: 100,
      width: 800,
      height: 300,
      parent: "sheet",
      lanes: {
        items: [
          { id: "a", title: "A", size: 1 },
          { id: "b", title: "B", size: 1 },
        ],
      },
    },
    block("laned", { parent: "sheet", x: 300, y: 300 }),
    line("link", {
      text: "mTLS",
      startBinding: { nodeId: "guarded", side: null },
      endBinding: { nodeId: "laned", side: null },
    }),
  ];

  it("finds nothing to do on a page it converted", () => {
    const doc = convert(page());
    const once = pageNodes(doc);
    const order = doc.getArray("order").toArray();
    again(doc);
    expect(pageNodes(doc)).toEqual(once);
    expect(doc.getArray("order").toArray()).toEqual(order);
    expect(once.some((node) => node.type === "zone" || node.type === "lanes")).toBe(false);
  });

  it("gives the same page on two replicas converting it at once", () => {
    const stored = pageDoc(page(), 0);
    const single = replica(stored);
    migratePage(single, { steps: STEPS });
    const [a, b] = [replica(stored), replica(stored)];
    migratePage(a, { steps: STEPS });
    migratePage(b, { steps: STEPS });
    merge(a, b);
    expect(pageNodes(a)).toEqual(pageNodes(b));
    const ids = pageNodes(a).map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    const sorted = (nodes: RawNode[]) =>
      [...nodes].sort((x, y) => String(x.id).localeCompare(String(y.id)));
    expect(sorted(pageNodes(a))).toEqual(sorted(pageNodes(single)));
    expect(byId(a).dmz).toMatchObject({ container: { encryption: { protocol: "mTLS" } } });
  });
});
