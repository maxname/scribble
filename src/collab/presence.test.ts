import { describe, expect, it } from "vitest";
import { groupPresence } from "./presence";

const state = (id: string, name: string, pageId: string | null) => ({
  user: { id, name },
  pageId,
});

describe("groupPresence", () => {
  it("splits others by page, one entry per user, without me", () => {
    const states = new Map<number, unknown>([
      [1, state("me", "Я", "p1")],
      [2, state("me", "Я", "p2")],
      [3, state("anna", "Анна", "p2")],
      [4, state("anna", "Анна", "p1")],
      [5, state("igor", "Игорь", "p2")],
      [6, { garbage: true }],
      [7, {}],
    ]);
    const presence = groupPresence(states, "me", "p1");
    expect(presence.here.map((peer) => peer.user.id)).toEqual(["anna"]);
    expect(presence.elsewhere.map((peer) => [peer.user.id, peer.pageId])).toEqual([["igor", "p2"]]);
  });

  it("puts everyone elsewhere when I am on no page", () => {
    const presence = groupPresence(new Map([[2, state("anna", "Анна", "p1")]]), "me", null);
    expect(presence.here).toEqual([]);
    expect(presence.elsewhere).toHaveLength(1);
  });
});
