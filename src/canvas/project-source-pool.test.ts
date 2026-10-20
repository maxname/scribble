import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { addNode } from "./doc";
import { openSourceSet, ProjectSourcePool } from "./project-source-pool";

const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const connection = () => ({ doc: new Y.Doc(), close: vi.fn(), flush: async () => {} });
describe("project source lifetimes", () => {
  it("keeps remote docs and their undo managers alive through registry and title changes", async () => {
    const remote = connection();
    const component = connection();
    const open = vi.fn(async (name: string) =>
      name.startsWith("component:") ? component : remote,
    );
    const pool = new ProjectSourcePool({ id: "a", doc: new Y.Doc() }, open);
    pool.reconcile(
      [
        { id: "a", name: "Own" },
        { id: "b", name: "Old title" },
      ],
      [],
    );
    await settle();
    const original = pool.getSnapshot().sources.pages[1]?.doc;
    pool.reconcile(
      [
        { id: "a", name: "Own" },
        { id: "b", name: "New title" },
      ],
      [{ id: "c", name: "Master" }],
    );
    await settle();
    expect(pool.getSnapshot().sources.pages[1]).toMatchObject({ name: "New title", doc: original });
    expect(remote.close).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(2);
    const update = vi.fn();
    pool.subscribe(update);
    addNode(remote.doc, { type: "rect", x: 0, y: 0, width: 32, height: 32 });
    expect(update).toHaveBeenCalled();
    pool.close();
    expect(remote.close).toHaveBeenCalledOnce();
    expect(component.close).toHaveBeenCalledOnce();
  });
  it("reports a failed source and retries without reopening the healthy ones", async () => {
    let failures = 1;
    const open = vi.fn(async () => {
      if (failures--) throw new Error("offline");
      return connection();
    });
    const pool = new ProjectSourcePool({ id: "a", doc: new Y.Doc() }, open);
    pool.reconcile([{ id: "b", name: "B" }], []);
    await settle();
    expect(pool.getSnapshot().error).toBeTruthy();
    pool.retry();
    await settle();
    expect(pool.getSnapshot().error).toBeNull();
    expect(pool.getSnapshot().sources.pages).toHaveLength(2);
    pool.close();
  });
  it("closes a late connection after a source was removed", async () => {
    const remote = connection();
    let release = (_value: ReturnType<typeof connection>) => {};
    const pool = new ProjectSourcePool(
      { id: "a", doc: new Y.Doc() },
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    pool.reconcile([{ id: "b", name: "B" }], []);
    pool.reconcile([], []);
    release(remote);
    await settle();
    expect(remote.close).toHaveBeenCalledOnce();
    expect(pool.getSnapshot().sources.pages).toHaveLength(1);
    pool.close();
  });
  it("waits for all export sources and closes partial results on failure", async () => {
    const remote = connection();
    await expect(
      openSourceSet(
        [
          { id: "a", name: "A" },
          { id: "b", name: "B" },
        ],
        [],
        async (name) => {
          if (name === "page:b") throw new Error("failed");
          return remote;
        },
      ),
    ).rejects.toThrow("failed");
    expect(remote.close).toHaveBeenCalledOnce();
  });
});
