import { PAGE_SCHEMA } from "@shared/page-schema";
import { describe, expect, it } from "vitest";
import { NEW_BUNDLE } from "./bundle";
import {
  assignCopyIds,
  clipboardText,
  placeBeside,
  placeCopies,
  readClipboard,
  serializeNodes,
} from "./clipboard";
import type { StyledNode } from "./doc";
import { DEFAULT_STYLE } from "./style";

const box: StyledNode = {
  id: "a",
  type: "rect",
  x: 32,
  y: 48,
  width: 96,
  height: 64,
  style: { ...DEFAULT_STYLE, fillStyle: "solid", fillColor: "#eaf2fd" },
  text: "API",
};
const line: StyledNode = {
  id: "b",
  type: "line",
  x1: 0,
  y1: 0,
  x2: 64,
  y2: 0,
  style: DEFAULT_STYLE,
  text: "",
};
const viewport = { x: 0, y: 0, width: 800, height: 600 };

const parseClipboard = (data: string) => readClipboard(data).nodes;

describe("clipboard payload", () => {
  it("round-trips nodes, keeping the original id as a reference", () => {
    const data = serializeNodes([box, line]);
    expect(JSON.parse(data)).toMatchObject({ scribble: 1, schema: PAGE_SCHEMA });
    expect(parseClipboard(data).map((n) => n.id)).toEqual(["a", "b"]);
    const withoutId = ({ id: _id, ...node }: StyledNode) => node;
    expect(parseClipboard(data).map(withoutId)).toEqual([box, line].map(withoutId));
    expect(readClipboard(data).newer).toBe(false);
  });

  it("keeps a component instance an instance (with the master's fields it shows)", () => {
    const instance = { ...box, type: "shape", kind: "database", componentRef: "c1" } as StyledNode;
    const [read] = parseClipboard(serializeNodes([instance]));
    expect(read).toMatchObject({ componentRef: "c1", kind: "database", text: "API" });
    const [copy] = assignCopyIds(placeCopies(read ? [read] : [], viewport, 1), () => "new");
    expect(copy?.node).toMatchObject({ componentRef: "c1" });
  });

  it("ignores foreign or malformed data", () => {
    expect(parseClipboard("hello")).toEqual([]);
    expect(parseClipboard(JSON.stringify({ nodes: [] }))).toEqual([]);
    expect(
      parseClipboard(JSON.stringify({ scribble: 1, nodes: [{ type: "rect", x: 0 }, 5, null] })),
    ).toEqual([]);
  });

  // A tab not reloaded since a page schema step copies what its pages held
  // then: converted as the page would be (here: a frame's type dropped).
  it("converts a copy from an older page schema (none said: 0)", () => {
    const { id: _, style, ...fields } = box;
    const frame = { type: "frame", x: 0, y: 0, width: 320, height: 240, text: "Вход" };
    const old = (extra: Record<string, unknown>) =>
      JSON.stringify({
        scribble: 1,
        ...extra,
        nodes: [
          { ...frame, frameType: "sequence", ref: "f" },
          { ...fields, ...style, ref: "a" },
        ],
      });
    for (const data of [old({}), old({ schema: 0 })]) {
      const pasted = readClipboard(data);
      expect(pasted.newer).toBe(false);
      expect(pasted.nodes.map((node) => [node.id, node.type])).toEqual([
        ["f", "frame"],
        ["a", "rect"],
      ]);
      expect(pasted.nodes[0]).not.toHaveProperty("frameType");
      expect(pasted.nodes[1]).toEqual(box);
    }
  });

  it("refuses a copy from a newer page schema", () => {
    const data = JSON.stringify({ ...JSON.parse(serializeNodes([box])), schema: PAGE_SCHEMA + 1 });
    expect(readClipboard(data)).toEqual({ nodes: [], newer: true });
  });

  it("exposes labels as plain text", () => {
    expect(clipboardText([box, line, { ...box, text: "DB" }])).toBe("API\nDB");
  });
});

describe("placeCopies", () => {
  it("offsets visible originals by grid steps (cascading)", () => {
    expect(placeCopies([box], viewport, 1)[0]).toMatchObject({ x: 48, y: 64 });
    expect(placeCopies([box], viewport, 2)[0]).toMatchObject({ x: 64, y: 80 });
  });

  it("keeps the group's layout and moves line ends together", () => {
    const [a, b] = placeCopies([box, line], viewport, 1);
    expect(a).toMatchObject({ x: 48, y: 64 });
    expect(b).toMatchObject({ x1: 16, y1: 16, x2: 80, y2: 16 });
  });

  it("centres off-screen originals in the viewport, on the grid", () => {
    const far = { ...box, x: 5000, y: 5000 };
    const [copy] = placeCopies([far], viewport, 1);
    expect(copy).toMatchObject({ x: 352, y: 272 });
  });
});

describe("placeBeside", () => {
  const frame: StyledNode = { ...box, id: "f", type: "frame", x: 0, y: 0, width: 400, height: 288 };
  const child: StyledNode = { ...box, id: "c", parent: "f" };

  it("puts the copy to the right, a gap away, content along", () => {
    const [f, c] = placeBeside([frame, child], []);
    expect(f).toMatchObject({ x: 464, y: 0 });
    expect(c).toMatchObject({ x: 32 + 464, y: 48 });
  });

  it("skips past what is in the way, or goes below when that is nearer", () => {
    const right = { x: 464, y: 0, width: 400, height: 288 };
    expect(placeBeside([frame], [right])[0]).toMatchObject({ x: 0, y: 352 });
    const narrow = { x: 464, y: 0, width: 96, height: 96 };
    const below = { x: 0, y: 352, width: 400, height: 288 };
    expect(placeBeside([frame], [narrow, below])[0]).toMatchObject({ x: 624, y: 0 });
  });

  it("keeps the gap from neighbours", () => {
    // Both spots next to it are a little short of room: below, the copy
    // moves on just past the small block, a gap away from it.
    const near = { x: 832, y: 192, width: 96, height: 96 };
    const under = { x: 0, y: 352, width: 16, height: 16 };
    expect(placeBeside([frame], [near, under])[0]).toMatchObject({ x: 0, y: 432 });
  });
});

describe("assignCopyIds", () => {
  it("re-attaches connectors to copied shapes and lets go of the rest", () => {
    const other: StyledNode = { ...box, id: "other" };
    const connector: StyledNode = {
      ...line,
      startBinding: { nodeId: "a", side: "right" },
      endBinding: { nodeId: "other", side: null },
    };
    let n = 0;
    const copies = assignCopyIds(placeCopies([box, connector], viewport, 1), () => `new-${++n}`);
    expect(copies.map((c) => c.id)).toEqual(["new-1", "new-2"]);
    expect(copies[1]?.node).toMatchObject({
      startBinding: { nodeId: "new-1", side: "right" },
      endBinding: null,
    });
    void other;
  });

  it("puts copied content into the copy of its frame, keeps other frames for the editor", () => {
    const frame: StyledNode = { ...box, id: "f", type: "frame", width: 400, height: 300 };
    const child: StyledNode = { ...box, id: "c", parent: "f" };
    const elsewhere: StyledNode = { ...box, id: "e", parent: "other-frame" };
    let n = 0;
    const copies = assignCopyIds(
      placeCopies([frame, child, elsewhere], viewport, 1),
      () => `new-${++n}`,
    );
    expect(copies[1]?.node).toMatchObject({ parent: "new-1" });
    expect(copies[2]?.node).toMatchObject({ parent: "other-frame" });
  });
});

it("keeps a copied link in the copy's bundle when its block is copied along", () => {
  let next = 0;
  const target = { ...box, id: "t" };
  const bundled = {
    ...line,
    startBinding: { nodeId: "a", side: null },
    endBinding: { nodeId: "t", side: null },
    bundle: "a",
  } as StyledNode;
  const copies = assignCopyIds(
    [
      { ...box, sourceId: "a", bundle: { ...NEW_BUNDLE, mode: "metro" } },
      { ...target, sourceId: "t" },
      { ...bundled, sourceId: "b" },
    ],
    () => `copy-${++next}`,
  );
  expect(copies[0]?.node).toMatchObject({ bundle: { mode: "metro" } });
  expect(copies[2]?.node).toMatchObject({
    startBinding: { nodeId: "copy-1" },
    bundle: "copy-1",
  });
  // Copied without its block, it is a line of its own.
  const alone = assignCopyIds([{ ...bundled, sourceId: "b" }], () => "solo");
  expect(alone[0]?.node).not.toHaveProperty("bundle");
});

it("keeps a block's real source distinct from the clipboard's original node id", () => {
  const reference = { ...box, id: "instance", ref: "source" };
  expect(readClipboard(serializeNodes([reference])).nodes[0]).toMatchObject({
    id: "instance",
    ref: "source",
  });
});

describe("references in copies", () => {
  const reference: StyledNode = { ...box, id: "reference", ref: "a", text: "API" };
  const sequence: StyledNode = {
    ...box,
    id: "seq",
    type: "sequence",
    sequence: {
      participants: [
        { id: "p1", name: "API", kind: "service", tone: "blue", ref: "a" },
        { id: "p2", name: "Elsewhere", kind: "service", tone: "blue", ref: "gone" },
      ],
      items: [],
    },
  };

  it("retargets copied references to sources copied along with them", () => {
    let i = 0;
    const copied = assignCopyIds(placeCopies([box, reference], viewport, 1), () => `new-${i++}`);
    expect(copied[1]?.node).toMatchObject({ ref: "new-0" });
  });

  it("keeps references to blocks on the page and lets go of the rest", () => {
    const onPage = new Set(["a"]);
    const kept = assignCopyIds(
      placeCopies([reference, sequence], viewport, 1),
      () => "copy",
      (id) => onPage.has(id),
    );
    expect(kept[0]?.node).toMatchObject({ ref: "a" });
    const participants = (n: (typeof kept)[number] | undefined) =>
      n?.node.type === "sequence" ? n.node.sequence?.participants : undefined;
    expect(participants(kept[1])?.map((p) => p.ref)).toEqual(["a", undefined]);
    // Pasted on another page: the copy keeps what it showed, without the link.
    const elsewhere = assignCopyIds(
      placeCopies([reference, sequence], viewport, 1),
      () => "copy",
      () => false,
    );
    expect(elsewhere[0]?.node).not.toHaveProperty("ref");
    expect(elsewhere[0]?.node).toMatchObject({ text: "API" });
    expect(participants(elsewhere[1])).toEqual([
      { id: "p1", name: "API", kind: "service", tone: "blue" },
      { id: "p2", name: "Elsewhere", kind: "service", tone: "blue" },
    ]);
  });

  it("keeps a participant's link to another page's block wherever it is pasted", () => {
    const cross: StyledNode = {
      ...sequence,
      sequence: {
        participants: [
          { id: "p", name: "DB", kind: "database", tone: "green", ref: "db", refPage: "p2" },
        ],
        items: [],
      },
    };
    const [copy] = assignCopyIds(
      placeCopies([cross], viewport, 1),
      () => "copy",
      () => false,
    );
    expect(copy?.node.type === "sequence" && copy.node.sequence?.participants).toEqual([
      { id: "p", name: "DB", kind: "database", tone: "green", ref: "db", refPage: "p2" },
    ]);
  });
});
