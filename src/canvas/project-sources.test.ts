import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addNode, deleteNode, readNodes, writeNodeFields } from "./doc";
import { History } from "./history";
import {
  blockReferenceSnapshots,
  componentBlocks,
  detachProjectReferences,
  projectReferrers,
  referenceSnapshots,
  sourceBlocks,
} from "./project-sources";
import { resolveRefs } from "./refs";

const block = {
  type: "shape",
  kind: "service",
  x: 0,
  y: 0,
  width: 120,
  height: 80,
  text: "API",
  icons: ["b1c138c1-0ced-49bf-9011-584775ac719c"],
} as const;
function setup() {
  const a = new Y.Doc();
  const b = new Y.Doc();
  addNode(a, { ...block, icons: [...block.icons] }, "source");
  addNode(
    b,
    {
      type: "sequence",
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      sequence: {
        participants: [
          { id: "p", name: "Old", kind: "service", tone: "blue", ref: "source", refPage: "a" },
        ],
        items: [],
      },
    },
    "sequence",
  );
  return {
    a,
    b,
    sources: {
      pages: [
        { id: "a", name: "Architecture", doc: a },
        { id: "b", name: "Scenario", doc: b },
      ],
      components: [],
    },
  };
}

describe("project references", () => {
  it("uses the live component in an unopened page and in local participant snapshots", () => {
    const { a, b, sources } = setup();
    const master = new Y.Doc();
    addNode(master, { ...block, icons: [...block.icons], text: "Master body" }, "master-node");
    writeNodeFields(a, "source", { componentRef: "master", text: "Stale cached name" });
    const project = {
      ...sources,
      components: [{ id: "master", name: "Current component", doc: master }],
    };
    const remote = sourceBlocks(project);
    expect(remote.find((source) => source.node.id === "source")?.node.text).toBe(
      "Current component",
    );
    expect(
      referenceSnapshots(readNodes(b), remote, new Set(["a", "b"]), "b")[0]?.sequence
        .participants[0]?.name,
    ).toBe("Current component");
    // Opening the source page must not revert the cache to its raw stored name.
    addNode(
      a,
      {
        type: "sequence",
        x: 0,
        y: 160,
        width: 400,
        height: 300,
        sequence: {
          participants: [
            { id: "p", name: "Old local", kind: "service", tone: "blue", ref: "source" },
          ],
          items: [],
        },
      },
      "local-sequence",
    );
    expect(
      referenceSnapshots(
        readNodes(a),
        remote,
        new Set(["a", "b"]),
        "a",
        componentBlocks(project),
      )[0]?.sequence.participants[0]?.name,
    ).toBe("Current component");
    master.destroy();
    a.destroy();
    b.destroy();
  });
  it("indexes usages on other pages and snapshots current names and icons", () => {
    const { a, b, sources } = setup();
    expect(projectReferrers(sources, "a", new Set(["source"]))[0]).toMatchObject({
      page: "b",
      kind: "participant",
      target: "source",
      frame: "Scenario",
    });
    const snapshots = referenceSnapshots(
      readNodes(b),
      sourceBlocks(sources),
      new Set(["a", "b"]),
      "b",
    );
    expect(snapshots[0]?.sequence.participants[0]).toMatchObject({
      name: "API",
      icons: ["b1c138c1-0ced-49bf-9011-584775ac719c"],
      refPage: "a",
    });
    deleteNode(a, "source");
    const cached = [{ ...readNodes(b)[0], sequence: snapshots[0]?.sequence }] as ReturnType<
      typeof readNodes
    >;
    expect(referenceSnapshots(cached, [], new Set(["b"]), "b")).toEqual([]);
    expect(
      referenceSnapshots(cached, [], new Set(["a", "b"]), "b")[0]?.sequence.participants[0],
    ).toMatchObject({
      name: "API",
      icons: ["b1c138c1-0ced-49bf-9011-584775ac719c"],
      lostRef: "source",
    });
    expect(
      referenceSnapshots(cached, [], new Set(["a", "b"]), "b")[0]?.sequence.participants[0]?.ref,
    ).toBeUndefined();
  });

  it("undoes and redoes a multi-page removal as one step", () => {
    const { a, b, sources } = setup();
    const history = new History(a, { onChange() {}, getSelection: () => [], setSelection() {} });
    const origin = Symbol("delete");
    const external = new Y.UndoManager([b.getMap("nodes"), b.getArray("order")], {
      trackedOrigins: new Set([origin]),
    });
    const refs = projectReferrers(sources, "a", new Set(["source"]));
    const targets = new Map(readNodes(a).map((node) => [node.id, node]));
    history.step();
    b.transact(() => detachProjectReferences(b, refs, targets, "everywhere"), origin);
    deleteNode(a, "source");
    history.attachExternal([external]);
    expect(readNodes(b)[0]).toMatchObject({ sequence: { participants: [] } });
    history.undo();
    expect(readNodes(a)).toHaveLength(1);
    expect(readNodes(b)[0]).toMatchObject({ sequence: { participants: [{ ref: "source" }] } });
    history.redo();
    expect(readNodes(a)).toHaveLength(0);
    expect(readNodes(b)[0]).toMatchObject({ sequence: { participants: [] } });
    history.undo();
    expect(readNodes(b)[0]).toMatchObject({ sequence: { participants: [{ ref: "source" }] } });
    history.destroy();
  });

  it("local deletion preserves a participant's icon and name", () => {
    const { a, b, sources } = setup();
    detachProjectReferences(
      b,
      projectReferrers(sources, "a", new Set(["source"])),
      new Map(readNodes(a).map((n) => [n.id, n])),
      "local",
    );
    const node = readNodes(b)[0];
    expect(node).toMatchObject({
      sequence: {
        participants: [
          { name: "API", icons: ["b1c138c1-0ced-49bf-9011-584775ac719c"], lostRef: "source" },
        ],
      },
    });
    expect(node?.type === "sequence" && node.sequence?.participants[0]?.ref).toBeUndefined();
  });

  it("resolves a component instance while retaining its placement", () => {
    const { a, b } = setup();
    addNode(b, { ...block, icons: [], x: 400, text: "old", componentRef: "master" }, "instance");
    const components = componentBlocks({
      pages: [],
      components: [{ id: "master", name: "Shared API", doc: a }],
    });
    expect(
      resolveRefs(readNodes(b), [], components).find((n) => n.id === "instance"),
    ).toMatchObject({
      text: "Shared API",
      icons: ["b1c138c1-0ced-49bf-9011-584775ac719c"],
      x: 400,
      componentRef: "master",
    });
  });
});

it("caches the latest component appearance for offline and deleted-master fallback", () => {
  const { a, b } = setup();
  addNode(b, { ...block, icons: [], text: "outdated", componentRef: "master" }, "instance");
  const masters = componentBlocks({
    pages: [],
    components: [{ id: "master", name: "Current name", doc: a }],
  });
  const patches = blockReferenceSnapshots(readNodes(b), [], masters);
  expect(patches[0]).toMatchObject({
    id: "instance",
    fields: { text: "Current name", icons: ["b1c138c1-0ced-49bf-9011-584775ac719c"] },
  });
});
