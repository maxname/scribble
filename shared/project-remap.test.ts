import { describe, expect, it } from "vitest";
import { type ProjectIdentityMap, remapProjectNode } from "./project-remap.ts";

const ids = (): ProjectIdentityMap => ({
  assets: new Map([["icon", "new-icon"]]),
  pages: new Map([["page", "new-page"]]),
  components: new Map([["master", "new-master"]]),
  nodePages: new Map([
    ["block", "new-page"],
    ["sheet", "new-page"],
  ]),
  pageNodes: new Map([["new-page", new Set(["block", "sheet"])]]),
  missingIcons: new Set(),
});
describe("portable project identities", () => {
  it("remaps participants and nested links without changing diagram identities", () => {
    const map = ids();
    const node = {
      id: "seq",
      type: "sequence",
      sequence: {
        participants: [{ id: "p", ref: "block", refPage: "page", icons: ["icon", "missing"] }],
        items: [{ id: "message", from: "p", to: "p" }],
      },
    };
    expect(remapProjectNode(node, map)).toMatchObject({
      sequence: {
        participants: [
          { id: "p", ref: "block", refPage: "new-page", icons: ["new-icon", "missing"] },
        ],
        items: node.sequence.items,
      },
    });
    expect(map.missingIcons).toEqual(new Set(["missing"]));
    expect(node.sequence.participants[0]?.refPage).toBe("page");
    const mind = {
      id: "mind",
      mindmap: {
        root: { id: "r", children: [{ id: "child", link: { page: "page", frame: "sheet" } }] },
      },
    };
    expect(remapProjectNode(mind, map)).toMatchObject({
      mindmap: { root: { children: [{ link: { page: "new-page", frame: "sheet" } }] } },
    });
  });
  it("recovers old archives by target id, and detaches omitted sources while keeping snapshots", () => {
    expect(
      remapProjectNode({ id: "ref", ref: "deleted", refPage: "page", text: "Cached" }, ids()),
    ).toEqual({ id: "ref", lostRef: "deleted", text: "Cached" });
    expect(
      remapProjectNode({ id: "ref", ref: "block", refPage: "old-v2-page" }, ids()),
    ).toMatchObject({ refPage: "new-page" });
    expect(
      remapProjectNode(
        { id: "ref", ref: "omitted", refPage: "old-page", text: "Cached service", icons: ["icon"] },
        ids(),
      ),
    ).toEqual({ id: "ref", lostRef: "omitted", text: "Cached service", icons: ["new-icon"] });
    expect(
      remapProjectNode(
        { id: "instance", componentRef: "master", iconLooks: { icon: { scale: 75 } } },
        ids(),
      ),
    ).toMatchObject({ componentRef: "new-master", iconLooks: { "new-icon": { scale: 75 } } });
    expect(
      remapProjectNode({ id: "instance", componentRef: "absent", text: "Cache" }, ids()),
    ).toEqual({ id: "instance", lostRef: "absent", text: "Cache" });
  });
  it("leaves references within their page as they are", () => {
    // Its block on the same page, or gone from it (the link is kept).
    for (const ref of ["block", "deleted"]) {
      const node = { id: "alias", type: "rect", ref, text: "Cached" };
      expect(remapProjectNode(node, ids())).toEqual(node);
    }
    const participant = { id: "p", name: "API", ref: "block" };
    expect(
      remapProjectNode({ id: "seq", sequence: { participants: [participant], items: [] } }, ids()),
    ).toEqual({ id: "seq", sequence: { participants: [participant], items: [] } });
  });
});
