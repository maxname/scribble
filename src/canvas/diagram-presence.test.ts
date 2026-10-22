import { describe, expect, it } from "vitest";
import { diagramPeers } from "./diagram-presence";

describe("diagram collaborators", () => {
  it("shows only other users editing the same diagram, once per user", () => {
    const user = (id: string, name: string) => ({ id, name, color: "#123abc" });
    const states = new Map<number, unknown>([
      [1, { user: user("me", "Я"), editingDiagram: "seq" }],
      [2, { user: user("a", "Анна"), editingDiagram: "seq" }],
      [3, { user: user("a", "Анна"), editingDiagram: "seq" }],
      [4, { user: user("b", "Борис"), editingDiagram: "map" }],
      [5, { user: user("c", "Ольга"), editingDiagram: null }],
    ]);
    expect(diagramPeers(states, "seq", "me")).toEqual([user("a", "Анна")]);
    expect(diagramPeers(states, null, "me")).toEqual([]);
  });

  it("rejects malformed awareness and sanitizes avatar colour", () => {
    expect(
      diagramPeers(
        new Map([
          [1, { editingDiagram: "seq", user: { id: "a", name: "Анна", color: "url(bad)" } }],
          [2, { editingDiagram: "seq", user: { id: 3, name: "Bad" } }],
        ]),
        "seq",
        null,
      ),
    ).toEqual([{ id: "a", name: "Анна", color: "#57504b" }]);
  });
});
