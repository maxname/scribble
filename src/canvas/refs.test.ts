import { describe, expect, it } from "vitest";
import type { StyledNode } from "./doc";
import { frameTree } from "./frames";
import { localCopy, referrerLabel, referrersOf, resolveRefs } from "./refs";
import { DEFAULT_STYLE } from "./style";

const block = (id: string, extra: Partial<StyledNode> = {}): StyledNode =>
  ({
    id,
    type: "shape",
    kind: "server",
    x: 0,
    y: 0,
    width: 128,
    height: 80,
    style: DEFAULT_STYLE,
    text: id,
    ...extra,
  }) as StyledNode;

describe("resolveRefs", () => {
  it("shows the block's form, words and icons", () => {
    const nodes = resolveRefs([
      block("api", { kind: "service", text: "Orders API", icons: ["i1"] } as Partial<StyledNode>),
      block("copy", {
        type: "rect",
        kind: undefined,
        ref: "api",
        text: "old",
        x: 300,
      } as Partial<StyledNode>),
    ]);
    expect(nodes[1]).toMatchObject({
      type: "shape",
      kind: "service",
      text: "Orders API",
      icons: ["i1"],
      x: 300,
      ref: "api",
    });
  });

  it("keeps its own when the block is gone or is a reference itself", () => {
    const lost = block("copy", { ref: "gone", text: "Своё" } as Partial<StyledNode>);
    expect(resolveRefs([lost])[0]).toBe(lost);
    const chain = [
      block("a"),
      block("b", { ref: "a" } as Partial<StyledNode>),
      block("c", { ref: "b", text: "c" } as Partial<StyledNode>),
    ];
    expect(resolveRefs(chain)[2]?.text).toBe("c");
  });

  it("makes a local copy without the link", () => {
    expect(localCopy(block("api", { text: "API" }))).toMatchObject({
      ref: null,
      text: "API",
      kind: "server",
    });
  });
});

describe("referrersOf", () => {
  const nodes = [
    block("pay", {
      type: "frame",
      kind: undefined,
      text: "Оплата заказа",
      width: 800,
      height: 600,
    } as Partial<StyledNode>),
    block("api", { text: "Airflow" }),
    block("copy", { ref: "api", parent: "pay", text: "Airflow" } as Partial<StyledNode>),
    block("jump", { link: { page: "p1", frame: "pay" }, text: "Касса" } as Partial<StyledNode>),
  ];
  const tree = frameTree(nodes);

  it("finds references to blocks and links to sheets", () => {
    const refs = referrersOf(nodes, tree, new Set(["api"]), "p1");
    expect(refs).toEqual([
      { id: "copy", target: "api", kind: "ref", frame: "Оплата заказа", name: "Airflow" },
    ]);
    expect(referrerLabel(refs[0] as never, false)).toBe("Оплата заказа · ссылка «Airflow»");
    const sheets = referrersOf(nodes, tree, new Set(["pay", "copy"]), "p1");
    expect(sheets.map((ref) => ref.id)).toEqual(["jump"]);
  });

  it("ignores what is deleted along", () => {
    expect(referrersOf(nodes, tree, new Set(["api", "copy"]), "p1")).toEqual([]);
  });
});
