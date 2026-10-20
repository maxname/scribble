import { describe, expect, it } from "vitest";
import {
  besideSpot,
  blocksToMindmap,
  blocksToSequence,
  convertBlocked,
  convertibleBlocks,
  linkParticipants,
  participantKindOf,
  pasteSpot,
  sharedFrame,
  sheetArea,
  unitsLabel,
} from "./convert";
import type { StyledNode } from "./doc";
import type { MindNode } from "./mindmap";
import type { SeqItem } from "./sequence";
import { DEFAULT_STYLE } from "./style";

const SIZE = { width: 160, height: 96 };

const block = (id: string, x: number, y: number, text = id, extra = {}): StyledNode =>
  ({ id, type: "rect", x, y, ...SIZE, style: DEFAULT_STYLE, text, ...extra }) as StyledNode;

const centre = (node: StyledNode) =>
  node.type === "line"
    ? { x: 0, y: 0 }
    : { x: node.x + node.width / 2, y: node.y + node.height / 2 };

// A line from `from`'s centre to `to`'s, bound to both.
const line = (id: string, from: StyledNode, to: StyledNode, extra = {}): StyledNode => {
  const a = centre(from);
  const b = centre(to);
  return {
    id,
    type: "line",
    x1: a.x,
    y1: a.y,
    x2: b.x,
    y2: b.y,
    startBinding: { nodeId: from.id, side: null },
    endBinding: { nodeId: to.id, side: null },
    style: DEFAULT_STYLE,
    text: "",
    ...extra,
  } as StyledNode;
};

const counter = () => {
  let n = 0;
  return () => `id${++n}`;
};

const messages = (items: SeqItem[]) =>
  items.flatMap((item) => (item.type === "message" ? [item] : []));

describe("what can be converted", () => {
  it("takes blocks only, and needs two of them", () => {
    const a = block("a", 0, 0);
    const frame = { ...block("f", 0, 0), type: "frame" } as StyledNode;
    const sticker = { ...block("s", 0, 0), type: "sticker" } as StyledNode;
    const l = line("l", a, a);
    expect(convertibleBlocks([a, frame, sticker, l]).map((node) => node.id)).toEqual(["a"]);
    expect(convertBlocked("sequence", 1)).toBe("нужны два блока или больше");
    expect(convertBlocked("sequence", 3)).toBeNull();
    expect(convertBlocked("mindmap", 3)).toBeNull();
    expect(convertBlocked("sequence", 25)).toBe("не больше 24 блоков");
  });

  it("counts the selection's units as blocks when they all are", () => {
    expect(unitsLabel(3, ["rect", "shape", "ellipse", "line"])).toBe("3 блока");
    expect(unitsLabel(5, ["rect", "rect", "rect", "rect", "triangle"])).toBe("5 блоков");
    expect(unitsLabel(2, ["rect", "frame"])).toBe("2 элемента");
    expect(unitsLabel(21, ["rect", "sticker"])).toBe("21 элемент");
  });

  it("never makes a data model of plain blocks", () => {
    expect(convertBlocked("datamodel", 3)).toBe("нужны блоки-таблицы");
  });

  it("gives a participant the kind of its block's form", () => {
    const shape = (kind: string) => ({ ...block("x", 0, 0), type: "shape", kind }) as StyledNode;
    expect(participantKindOf(shape("users"))).toBe("actor");
    expect(participantKindOf(shape("database"))).toBe("database");
    expect(participantKindOf(shape("queue"))).toBe("queue");
    expect(participantKindOf(shape("cloud"))).toBe("external");
    expect(participantKindOf(block("r", 0, 0))).toBe("service");
  });
});

describe("blocks → sequence", () => {
  it("makes participants of the blocks left to right, each standing for its block", () => {
    const db = { ...block("db", 640, 0, "Postgres Pro\nDWH"), type: "shape", kind: "database" };
    const api = block("api", 320, 200, "Order API");
    const client = { ...block("client", 0, 100, "Клиент"), type: "shape", kind: "user" };
    const settings = blocksToSequence([db, api, client] as StyledNode[], [], counter());
    expect(settings.participants).toEqual([
      { id: "id1", name: "Клиент", kind: "actor", tone: "orange", ref: "client" },
      { id: "id2", name: "Order API", kind: "service", tone: "blue", ref: "api" },
      { id: "id3", name: "Postgres Pro", kind: "database", tone: "violet", ref: "db" },
    ]);
    expect(settings.items).toEqual([]);
  });

  it("makes messages of the lines between the blocks, from start to end", () => {
    const a = block("a", 0, 0, "A");
    const b = block("b", 320, 0, "B");
    const outside = block("c", 640, 0, "C");
    const lines = [
      line("ab", a, b, { text: "pay()" }),
      line("ba", b, a, { y1: 100, y2: 100 }),
      line("bc", b, outside),
      { ...line("free", a, b), endBinding: null } as StyledNode,
    ];
    const settings = blocksToSequence([a, b], lines, counter());
    const [first, second] = settings.participants;
    expect(messages(settings.items)).toEqual([
      { type: "message", id: "id3", from: first?.id, to: second?.id, text: "pay()", kind: "sync" },
      { type: "message", id: "id4", from: second?.id, to: first?.id, text: "вызов", kind: "sync" },
    ]);
  });

  it("orders messages by step numbers first, then top to bottom and left to right", () => {
    const a = block("a", 0, 0);
    const b = block("b", 320, 0);
    const at = (y: number, x = 0) => ({ y1: y, y2: y, x1: x, x2: x + 100 });
    const lines = [
      line("low", a, b, { text: "low", ...at(300) }),
      line("high", a, b, { text: "high", ...at(100) }),
      line("right", a, b, { text: "right", ...at(100, 200) }),
      line("s3a", a, b, { text: "3a", step: "3a", ...at(0) }),
      line("s10", a, b, { text: "10", step: "10", ...at(0) }),
      line("s3", a, b, { text: "3", step: "3", ...at(500) }),
    ];
    const order = messages(blocksToSequence([a, b], lines, counter()).items).map((m) => m.text);
    expect(order).toEqual(["3", "3a", "10", "high", "right", "low"]);
  });

  it("puts a label on one line and reads a dashed link as an event", () => {
    const a = block("a", 0, 0);
    const b = block("b", 320, 0);
    const dashed = { ...DEFAULT_STYLE, strokeStyle: "dashed" as const, endArrow: "arrow" as const };
    const settings = blocksToSequence(
      [a, b],
      [line("l", a, b, { text: "order\n  created", style: dashed })],
      counter(),
    );
    expect(messages(settings.items)[0]).toMatchObject({ text: "order created", kind: "async" });
  });

  it("keeps a line from a block to itself as a call to itself", () => {
    const a = block("a", 0, 0);
    const b = block("b", 320, 0);
    const settings = blocksToSequence([a, b], [line("self", a, a)], counter());
    const [message] = messages(settings.items);
    expect(message?.from).toBe(message?.to);
  });
});

describe("blocks → mind map", () => {
  const texts = (node: MindNode): unknown => ({
    [node.text]: node.children.map(texts),
  });

  it("puts the topmost block (the leftmost of a tie) in the centre", () => {
    const left = block("l", 0, 100, "Left");
    const top = block("t", 400, 0, "Top");
    const tie = block("tie", 200, 0, "Tie");
    const map = blocksToMindmap([left, top, tie], [], counter());
    expect(map.root.text).toBe("Tie");
    expect(map.root.layout).toBe("mindmap");
  });

  it("follows lines breadth-first whichever way they point", () => {
    const root = block("r", 300, 0, "Тема");
    const a = block("a", 0, 200, "A");
    const b = block("b", 600, 200, "B");
    const a1 = block("a1", 0, 400, "A1");
    const lines = [
      line("ra", root, a),
      line("br", b, root), // pointing at the centre
      line("a1a", a1, a),
      line("ab", a, b), // a second way to B: B is already a branch of the centre
    ];
    const map = blocksToMindmap([a1, b, a, root], lines, counter());
    expect(texts(map.root)).toEqual({ Тема: [{ A: [{ A1: [] }] }, { B: [] }] });
  });

  it("hangs the blocks no line reaches off the centre, with what they are joined to", () => {
    const root = block("r", 0, 0, "Тема");
    const a = block("a", 0, 200, "A");
    const lone = block("lone", 400, 300, "Lone");
    const x = block("x", 400, 100, "X");
    const y = block("y", 800, 100, "Y");
    const lines = [line("ra", root, a), line("xy", y, x)];
    const map = blocksToMindmap([root, a, lone, x, y], lines, counter());
    expect(texts(map.root)).toEqual({ Тема: [{ A: [] }, { X: [{ Y: [] }] }, { Lone: [] }] });
  });

  it("names a node by its block's words on one line, else by its form", () => {
    const root = block("r", 0, 0, "Платёж\nпо карте");
    const empty = block("e", 0, 200, "");
    const map = blocksToMindmap([root, empty], [line("re", root, empty)], counter());
    expect(map.root.text).toBe("Платёж по карте");
    expect(map.root.children[0]?.text).toBe("Прямоугольник");
  });
});

describe("participants named like blocks", () => {
  it("stand for the block of that name", () => {
    const settings = linkParticipants(
      {
        participants: [
          { id: "p", name: "order api", kind: "service", tone: "blue" },
          { id: "q", name: "Банк", kind: "external", tone: "green" },
          { id: "r", name: "Postgres", kind: "database", tone: "grey", ref: "kept" },
        ],
        items: [],
      },
      [block("api", 0, 0, "Order API\nv2"), block("pg", 0, 0, "Postgres")],
    );
    expect(settings.participants.map((p) => p.ref)).toEqual(["api", undefined, "kept"]);
  });
});

describe("where the diagram goes", () => {
  it("is the innermost frame holding every block, else the page", () => {
    const chains: Record<string, string[]> = {
      a: ["inner", "outer"],
      b: ["inner", "outer"],
      c: ["outer"],
      d: [],
    };
    const of = (id: string) => chains[id] ?? [];
    expect(sharedFrame(["a", "b"], of)).toBe("inner");
    expect(sharedFrame(["a", "c"], of)).toBe("outer");
    expect(sharedFrame(["a", "d"], of)).toBeNull();
    expect(sharedFrame([], of)).toBeNull();
  });

  const size = { width: 320, height: 160 };
  const around = { x: 0, y: 0, width: 480, height: 96 };

  it("goes right of the blocks on the page", () => {
    expect(besideSpot(size, around, [around], null)).toEqual({ x: 544, y: 0 });
  });

  it("goes below them when the frame has no room on their right", () => {
    const frame = sheetArea({ x: -32, y: -48, width: 640, height: 480 });
    const at = besideSpot(size, around, [around], frame);
    expect(at.y).toBeGreaterThanOrEqual(96 + 64);
    expect(at.x).toBeGreaterThanOrEqual(frame.x);
    expect(at.x + size.width).toBeLessThanOrEqual(frame.x + frame.width);
  });

  it("goes past what is already right of the blocks", () => {
    const taken = { x: 544, y: -64, width: 320, height: 320 };
    const at = besideSpot(size, around, [around, taken], null);
    expect(at.x).toBeGreaterThanOrEqual(544);
    const clear =
      at.x + size.width <= taken.x ||
      at.x >= taken.x + taken.width ||
      at.y + size.height <= taken.y ||
      at.y >= taken.y + taken.height;
    expect(clear).toBe(true);
  });

  it("stays right of the blocks when the frame is full (it grows)", () => {
    const frame = sheetArea({ x: -32, y: -48, width: 544, height: 224 });
    expect(besideSpot(size, around, [around], frame)).toEqual({ x: 544, y: 0 });
  });
});

describe("where something pasted goes", () => {
  const size = { width: 320, height: 160 };

  it("is centred on the point when that is free", () => {
    expect(pasteSpot(size, { x: 400, y: 400 }, [], null)).toEqual({ x: 240, y: 320 });
  });

  it("keeps clear of what is there", () => {
    const taken = { x: 200, y: 300, width: 400, height: 200 };
    const at = pasteSpot(size, { x: 400, y: 400 }, [taken], null);
    const clear =
      at.x + size.width <= taken.x ||
      at.x >= taken.x + taken.width ||
      at.y + size.height <= taken.y ||
      at.y >= taken.y + taken.height;
    expect(clear).toBe(true);
  });

  it("stays inside the frame's area, starting from its edge for a point near it", () => {
    const area = sheetArea({ x: 0, y: 0, width: 800, height: 600 });
    expect(pasteSpot(size, { x: 40, y: 60 }, [], area)).toEqual({ x: 32, y: 48 });
  });
});
