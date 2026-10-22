// Remap only project-owned identities. Canvas node, ER column and bundle edge
// ids remain stable inside the imported documents.
import type { RawNode } from "./preview.ts";

export interface ProjectIdentityMap {
  assets: ReadonlyMap<string, string>;
  pages: ReadonlyMap<string, string>;
  components: ReadonlyMap<string, string>;
  // Unique node ids also recover cross-page references from v1/v2 archives,
  // whose manifests did not carry their original page ids.
  nodePages: ReadonlyMap<string, string>;
  pageNodes?: ReadonlyMap<string, ReadonlySet<string>>;
  missingIcons: Set<string>;
}
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function remapProjectNode(node: RawNode, ids: ProjectIdentityMap): RawNode {
  const remap = (value: Record<string, unknown>): Record<string, unknown> => {
    const next = { ...value };
    if (Array.isArray(value.icons))
      next.icons = value.icons.map((id) => {
        const mapped = typeof id === "string" ? ids.assets.get(id) : undefined;
        if (!mapped) ids.missingIcons.add(String(id));
        return mapped ?? id;
      });
    if (record(value.iconLooks))
      next.iconLooks = Object.fromEntries(
        Object.entries(value.iconLooks).map(([id, look]) => [ids.assets.get(id) ?? id, look]),
      );
    // A reference without a page is to a block of its own page (as every one
    // is now: shared/page-references.ts): left as it is. One with a page was
    // written across pages; its page is remapped here, and the page's
    // conversion makes it local when its block is elsewhere.
    if (typeof value.ref === "string" && typeof value.refPage === "string") {
      const mapped = ids.pages.get(value.refPage);
      const page =
        (mapped && (!ids.pageNodes || ids.pageNodes.get(mapped)?.has(value.ref))
          ? mapped
          : undefined) || ids.nodePages.get(value.ref);
      if (page) next.refPage = page;
      else {
        delete next.ref;
        delete next.refPage;
        next.lostRef = value.ref;
      }
    }
    // An instance of a component the file lacks becomes a plain block: it
    // keeps the master's fields it cached (src/canvas/components.ts).
    if (typeof value.componentRef === "string") {
      const component = ids.components.get(value.componentRef);
      if (component) next.componentRef = component;
      else delete next.componentRef;
    }
    if (record(value.link) && typeof value.link.page === "string") {
      const page =
        ids.pages.get(value.link.page) ||
        (typeof value.link.frame === "string" && ids.nodePages.get(value.link.frame));
      if (page) next.link = { ...value.link, page };
    }
    return next;
  };
  const result = remap(node) as RawNode;
  if (record(node.sequence) && Array.isArray(node.sequence.participants))
    result.sequence = {
      ...node.sequence,
      participants: node.sequence.participants.map((p) => (record(p) ? remap(p) : p)),
    };
  if (record(node.mindmap)) {
    const visit = (value: unknown, depth = 0): unknown => {
      if (!record(value) || depth > 600) return value;
      return {
        ...remap(value),
        ...(Array.isArray(value.children) && {
          children: value.children.map((child) => visit(child, depth + 1)),
        }),
      };
    };
    result.mindmap = { ...node.mindmap, root: visit(node.mindmap.root) };
  }
  return result;
}
