import { describe, expect, it } from "vitest";
import {
  canSaveAsComponent,
  componentForm,
  componentIndex,
  componentName,
  instanceCount,
  masterFields,
  masterNode,
  masterPatch,
  matchComponents,
  PENDING_MS,
  patchComponent,
  resolveComponents,
  withPending,
} from "./components";
import type { StyledNode } from "./doc";
import { deriveScene } from "./scene";
import { DEFAULT_STYLE } from "./style";

const block = (id: string, extra: Record<string, unknown> = {}): StyledNode =>
  ({
    id,
    type: "rect",
    x: 0,
    y: 0,
    width: 128,
    height: 64,
    style: DEFAULT_STYLE,
    text: id,
    ...extra,
  }) as StyledNode;

const ICON = "6f1d1c4e-8a9b-4c3d-9e2f-1a2b3c4d5e6f";

// The API's list: masters as stored (flat fields).
const listed = (master: Record<string, unknown> | null, name = "Postgres", id = "c1") => [
  { id, name, master },
];
const PG = {
  id: "m",
  type: "shape",
  kind: "database",
  x: 0,
  y: 0,
  width: 96,
  height: 80,
  text: "Postgres",
  icons: [ICON],
  strokeColor: "#3b82f6",
};

describe("componentIndex", () => {
  it("parses masters like the page's nodes; anything but a block is none", () => {
    const index = componentIndex([
      ...listed(PG),
      ...listed(null, "Empty", "c2"),
      ...listed({ id: "l", type: "line", x1: 0, y1: 0, x2: 1, y2: 1 }, "Line", "c3"),
      ...listed({ id: "x", type: "rect", x: "bad" }, "Broken", "c4"),
    ]);
    expect(index.get("c1")?.master).toMatchObject({ type: "shape", kind: "database" });
    expect(index.get("c1")?.master?.style.strokeColor).toBe("#3b82f6");
    for (const id of ["c2", "c3", "c4"]) expect(index.get(id)?.master).toBeNull();
  });
});

describe("resolveComponents", () => {
  const index = componentIndex(listed(PG));
  const instance = block("i", { componentRef: "c1", text: "old", x: 300, kind: undefined });

  it("shows the master's form, words and icons; box, style and links stay the instance's", () => {
    const [shown] = resolveComponents([instance], index);
    expect(shown).toMatchObject({
      id: "i",
      type: "shape",
      kind: "database",
      text: "Postgres",
      icons: [ICON],
      x: 300,
      width: 128,
      componentRef: "c1",
    });
    expect(shown?.style).toBe(DEFAULT_STYLE);
  });

  it("keeps an unchanged instance the same object; a new list resolves it again", () => {
    const nodes = [instance, block("plain")];
    const first = resolveComponents(nodes, index);
    expect(resolveComponents(nodes, index)[0]).toBe(first[0]);
    expect(resolveComponents(nodes, componentIndex(listed(PG)))[0]).not.toBe(first[0]);
    // No instances: the same array.
    const plain = [block("a")];
    expect(resolveComponents(plain, index)).toBe(plain);
  });

  it("leaves an instance of a component not listed, or without a master, its own copy", () => {
    expect(resolveComponents([instance], new Map())[0]).toBe(instance);
    expect(resolveComponents([instance], componentIndex(listed(null)))[0]).toBe(instance);
  });

  it("is what the scene draws; a reference to an instance shows the master too", () => {
    const ref = block("r", { ref: "i", text: "x" });
    const scene = deriveScene([instance, ref], undefined, index);
    expect(scene.byId.get("i")?.text).toBe("Postgres");
    expect(scene.byId.get("r")).toMatchObject({ text: "Postgres", kind: "database" });
  });
});

describe("masters and instances' fields", () => {
  it("caches the master's fields, clearing what it lacks", () => {
    const master = componentIndex(listed(PG)).get("c1")?.master as StyledNode;
    expect(masterFields(master)).toEqual({
      type: "shape",
      kind: "database",
      text: "Postgres",
      rich: null,
      icons: [ICON],
      iconLooks: null,
    });
  });

  it("picks the master's fields out of a write", () => {
    expect(masterPatch({ text: "a", x: 1, icons: [], fillColor: "#fff" })).toEqual({
      text: "a",
      icons: [],
    });
  });

  it("patches a component's master optimistically, its style kept", () => {
    const component = componentIndex(listed(PG)).get("c1");
    if (!component) throw new Error("no component");
    const next = patchComponent(component, { text: "PG", kind: "storage", x: 50 });
    expect(next.master).toMatchObject({ text: "PG", kind: "storage", x: 0 });
    expect(next.master?.style.strokeColor).toBe("#3b82f6");
    // Formatting dropped (null), icons cleared.
    expect(patchComponent(component, { rich: null, icons: null }).master?.icons).toBeUndefined();
    const empty = componentIndex(listed(null)).get("c1");
    if (!empty) throw new Error("no component");
    expect(patchComponent(empty, { text: "x" })).toBe(empty);
  });

  it("saves a block as a master: shown fields at the origin, no page ties", () => {
    const node = block("b", {
      type: "shape",
      kind: "queue",
      x: 40,
      y: 80,
      parent: "f",
      groups: [{ id: "g", name: "G" }],
      ref: "other",
      step: "3",
      text: "Kafka",
    });
    const master = masterNode(node as never);
    expect(master).toMatchObject({ type: "shape", kind: "queue", x: 0, y: 0, text: "Kafka" });
    expect(master.fillColor).toBe(DEFAULT_STYLE.fillColor);
    for (const key of ["id", "parent", "groups", "ref", "step", "style"]) {
      expect(master).not.toHaveProperty(key);
    }
  });

  it("names a component after the first line of its block", () => {
    expect(componentName(block("b", { text: "  Orders API\nv2" }))).toBe("Orders API");
    expect(componentName(block("b", { text: " " }))).toBe("Компонент");
  });

  it("saves blocks, not instances or other nodes", () => {
    expect(canSaveAsComponent(block("b"))).toBe(true);
    expect(canSaveAsComponent(block("b", { componentRef: "c1" }))).toBe(false);
    expect(canSaveAsComponent(block("f", { type: "frame" }))).toBe(false);
    expect(canSaveAsComponent(undefined)).toBe(false);
  });

  it("counts a component's instances on the page", () => {
    const nodes = [block("a", { componentRef: "c1" }), block("b", { componentRef: "c2" })];
    expect(instanceCount(nodes, "c1")).toBe(1);
    expect(instanceCount(nodes, "c3")).toBe(0);
  });

  it("gives a component's badge its master's form", () => {
    const index = componentIndex([...listed(PG), ...listed(null, "E", "c2")]);
    expect(componentForm(index.get("c1") as never)).toBe("database");
    expect(componentForm(index.get("c2") as never)).toBe("rect");
  });
});

describe("withPending", () => {
  const listedPg = { id: "c1", name: "Postgres", master: PG as Record<string, unknown> };

  it("shows a new component's master until the list has one", () => {
    const pending = new Map([["c1", { master: PG, patch: {}, at: 0 }]]);
    const before = withPending([{ ...listedPg, master: null }], pending, 1000);
    expect(before).toEqual({ list: [listedPg], settled: [] });
    expect(withPending([listedPg], pending, 1000)).toEqual({ list: [listedPg], settled: ["c1"] });
  });

  it("puts fields changed through an instance over a list that does not show them yet", () => {
    const pending = new Map([["c1", { patch: { text: "PG", icons: null }, at: 0 }]]);
    const { list, settled } = withPending([listedPg], pending, 1000);
    expect(settled).toEqual([]);
    expect(list[0]?.master).toMatchObject({ text: "PG", kind: "database" });
    expect(list[0]?.master).not.toHaveProperty("icons");
    // The list shows them: forgotten.
    const stored = { ...listedPg, master: { ...PG, text: "PG", icons: null } };
    expect(withPending([stored], pending, 1000).settled).toEqual(["c1"]);
    // Too old: the list as it is.
    expect(withPending([listedPg], pending, PENDING_MS + 1)).toEqual({
      list: [listedPg],
      settled: ["c1"],
    });
  });
});

describe("matchComponents", () => {
  const index = componentIndex([
    ...listed(null, "Postgres реплика", "a"),
    ...listed(null, "Postgres", "b"),
    ...listed(null, "Главный Postgres", "c"),
    ...listed(null, "Kafka", "d"),
  ]);
  it("ranks the whole name, then a start, then a part; ё = е", () => {
    expect(matchComponents("postgres", index.values(), 5).map((m) => m.component.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
    expect(matchComponents("postgres", index.values(), 1)[0]?.marks).toEqual([[0, 8]]);
    expect(matchComponents("  ", index.values(), 5)).toEqual([]);
    expect(matchComponents("главныи", index.values(), 5)).toEqual([]);
    expect(
      matchComponents("ёж", componentIndex(listed(null, "Ежи")).values(), 5).map(
        (m) => m.component.name,
      ),
    ).toEqual(["Ежи"]);
  });
});
