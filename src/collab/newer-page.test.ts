import { META, PAGE_SCHEMA, SCHEMA_KEY } from "@shared/page-schema";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { watchNewerPage } from "./newer-page";

// What the server sends: a page stamped with a schema.
function stamped(schema: number): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap(META).set(SCHEMA_KEY, schema);
  return Y.encodeStateAsUpdate(doc);
}

describe("watchNewerPage", () => {
  it("tells when the page's schema passes this tab's, as it syncs and later", () => {
    const server = new Y.Doc();
    const send = (change: () => void) => {
      const before = Y.encodeStateVector(server);
      change();
      return Y.encodeStateAsUpdate(server, before);
    };
    const doc = new Y.Doc();
    const changed = vi.fn();
    const stop = watchNewerPage(doc, changed);
    expect(changed).not.toHaveBeenCalled();
    Y.applyUpdate(
      doc,
      send(() => server.getMap(META).set(SCHEMA_KEY, PAGE_SCHEMA)),
    );
    expect(changed).not.toHaveBeenCalled();
    // A newer server converted it (the tab connected again after a deploy).
    Y.applyUpdate(
      doc,
      send(() => server.getMap(META).set(SCHEMA_KEY, PAGE_SCHEMA + 1)),
    );
    expect(changed).toHaveBeenLastCalledWith(true);
    expect(changed).toHaveBeenCalledOnce();
    stop();
    doc.getMap(META).set(SCHEMA_KEY, PAGE_SCHEMA);
    expect(changed).toHaveBeenCalledOnce();
  });

  it("tells at once about a page that is newer already", () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, stamped(PAGE_SCHEMA + 3));
    const changed = vi.fn();
    watchNewerPage(doc, changed);
    expect(changed).toHaveBeenCalledWith(true);
  });
});
