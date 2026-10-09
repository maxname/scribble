import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addNode, readNodes, type StyledNode } from "./doc";
import type { GroupRef } from "./geometry";
import {
  chainsAfterGrouping,
  chainsAfterRenaming,
  chainsAfterUngrouping,
  chainsLeavingGroups,
  gatheredOrder,
  groupName,
  groupPath,
  nextGroupName,
  remapCopiedGroups,
  selectedGroup,
  selectedUnits,
  unitIds,
} from "./groups";
import { DEFAULT_STYLE } from "./style";

const g1: GroupRef = { id: "g1", name: "ETL" };
const g2: GroupRef = { id: "g2", name: "Хранилища" };

function rect(id: string, groups?: GroupRef[]): StyledNode {
  return {
    id,
    type: "rect",
    x: 0,
    y: 0,
    width: 32,
    height: 32,
    ...(groups && { groups }),
    style: DEFAULT_STYLE,
    text: "",
  };
}

// a, [g1: b, [g2: c, d]], e
const nodes = [rect("a"), rect("b", [g1]), rect("c", [g1, g2]), rect("d", [g1, g2]), rect("e")];

describe("units", () => {
  it("picks the outermost group below the context", () => {
    expect(unitIds(nodes, nodes[2] as StyledNode, [])).toEqual(["b", "c", "d"]);
    expect(unitIds(nodes, nodes[2] as StyledNode, ["g1"])).toEqual(["c", "d"]);
    expect(unitIds(nodes, nodes[2] as StyledNode, ["g1", "g2"])).toEqual(["c"]);
    expect(unitIds(nodes, nodes[0] as StyledNode, [])).toEqual(["a"]);
  });

  it("knows when the selection is exactly one group", () => {
    expect(selectedGroup(nodes, ["b", "c", "d"], [])).toBe("g1");
    expect(selectedGroup(nodes, ["c", "d"], ["g1"])).toBe("g2");
    expect(selectedGroup(nodes, ["a", "b", "c", "d"], [])).toBeNull();
    expect(selectedUnits(nodes, ["a", "b", "c", "d"], [])).toEqual([
      { id: "a", group: false },
      { id: "g1", group: true },
    ]);
  });

  it("names groups and finds where they sit", () => {
    expect(groupName(nodes, "g2")).toBe("Хранилища");
    expect(groupPath(nodes, "g2")).toEqual(["g1"]);
    expect(groupPath(nodes, "g1")).toEqual([]);
    expect(nextGroupName([rect("x", [{ id: "q", name: "Группа 1" }])])).toBe("Группа 2");
  });
});

describe("grouping", () => {
  it("puts the new group right below the context", () => {
    const chains = chainsAfterGrouping(nodes, ["a", "b", "c", "d"], [], { id: "n", name: "N" });
    expect(chains.get("a")).toEqual([{ id: "n", name: "N" }]);
    expect(chains.get("c")).toEqual([{ id: "n", name: "N" }, g1, g2]);
    const inner = chainsAfterGrouping(nodes, ["b"], ["g1"], { id: "n", name: "N" });
    expect(inner.get("b")).toEqual([g1, { id: "n", name: "N" }]);
  });

  it("ungroups and renames", () => {
    expect(chainsAfterUngrouping(nodes, "g1").get("c")).toEqual([g2]);
    expect(chainsAfterRenaming(nodes, "g2", "БД").get("d")).toEqual([g1, { id: "g2", name: "БД" }]);
  });

  it("drops groups a moved node leaves behind", () => {
    const chains = chainsLeavingGroups(nodes, new Set(["c", "d"]));
    expect(chains.get("c")).toEqual([g2]);
    expect(chainsLeavingGroups(nodes, new Set(["b", "c", "d"])).size).toBe(0);
  });

  it("gathers members in the z-order at the topmost one", () => {
    expect(gatheredOrder(["a", "x", "b", "y", "c", "z"], new Set(["a", "c"]))).toEqual([
      "x",
      "b",
      "y",
      "a",
      "c",
      "z",
    ]);
  });
});

describe("remapCopiedGroups", () => {
  it("gives whole groups new ids, keeps partial ones on the page, drops the rest", () => {
    let n = 0;
    const result = remapCopiedGroups(
      [[g1, g2], [g1]],
      (id) => id === "g2",
      (id) => id === "g1",
      () => `new-${++n}`,
    );
    expect(result).toEqual([[g1, { id: "new-1", name: "Хранилища" }], [g1]]);
    expect(
      remapCopiedGroups(
        [[g1]],
        () => false,
        () => false,
        () => "x",
      ),
    ).toEqual([[]]);
  });
});

describe("stored chains", () => {
  it("round-trips through the document and ignores malformed entries", () => {
    const doc = new Y.Doc();
    addNode(doc, { type: "rect", x: 0, y: 0, width: 32, height: 32, groups: [g1, g2] }, "a");
    addNode(doc, { type: "rect", x: 0, y: 0, width: 32, height: 32 }, "b");
    doc
      .getMap<Y.Map<unknown>>("nodes")
      .get("b")
      ?.set("groups", [g1, { id: 5 }, g2]);
    const [a, b] = readNodes(doc);
    expect(a?.groups).toEqual([g1, g2]);
    expect(b?.groups).toEqual([g1]);
  });
});
