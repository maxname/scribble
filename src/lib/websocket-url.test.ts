import { describe, expect, it } from "vitest";
import { websocketUrl } from "./websocket-url";

describe("websocketUrl", () => {
  it("keeps absolute URLs and resolves paths on this origin", () => {
    expect(websocketUrl("ws://127.0.0.1:1234", { protocol: "http:", host: "x" })).toBe(
      "ws://127.0.0.1:1234",
    );
    expect(websocketUrl("/collab", { protocol: "https:", host: "app.example.com" })).toBe(
      "wss://app.example.com/collab",
    );
    expect(websocketUrl("collab", { protocol: "http:", host: "localhost:8080" })).toBe(
      "ws://localhost:8080/collab",
    );
  });
});
