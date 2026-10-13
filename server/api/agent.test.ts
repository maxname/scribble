import { describe, expect, it, vi } from "vitest";
import type { ChatRequest } from "../agent/llm.ts";
import { LlmError } from "../agent/llm.ts";
import type { Role } from "../permissions.ts";
import { createApp } from "./app.ts";
import type { AgentDeps } from "./routes/agent.ts";
import type { ApiStore } from "./store.ts";

const PID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const PAGE = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const PATH = `/api/projects/${PID}/pages/${PAGE}/agent`;

function setup(role: Role | null, agent?: AgentDeps) {
  const store = {
    upsertUser: async () => {},
    getProjectRole: async () => role,
    getPage: async (_: string, id: string) => (id === PAGE ? { id, name: "Page 1" } : null),
  } as unknown as ApiStore;
  const app = createApp({
    verifyToken: async () => ({ id: "u", name: "u", email: "u@x" }),
    store,
    notifier: { closeDocuments: vi.fn() },
    corsOrigins: [],
    ...(agent && { agent }),
  });
  return (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { Authorization: "Bearer t", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
}

function fakeAgent(chat: (request: ChatRequest) => AsyncIterable<string>): AgentDeps {
  return {
    provider: "anthropic",
    model: "m",
    chat,
    readPage: async () => [
      { id: "n1", type: "rect", x: 0, y: 0, width: 10, height: 10, text: "API" },
    ],
  };
}

const lines = async (response: Response) =>
  (await response.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));

const ask = { messages: [{ role: "user", text: "Что тут?" }], selection: ["n1"] };

describe("agent routes", () => {
  it("reports whether the agent is configured", async () => {
    expect(await (await setup("viewer")("GET", "/api/agent")).json()).toEqual({ enabled: false });
    const on = setup(
      "viewer",
      fakeAgent(async function* () {}),
    );
    expect(await (await on("GET", "/api/agent")).json()).toEqual({
      enabled: true,
      provider: "anthropic",
      model: "m",
    });
  });

  it("streams the answer with the page described in the instructions", async () => {
    let seen: ChatRequest | undefined;
    const request = setup(
      "viewer",
      fakeAgent(async function* (req) {
        seen = req;
        yield "Это ";
        yield "API.";
      }),
    );
    const response = await request("POST", PATH, ask);
    expect(response.status).toBe(200);
    expect(await lines(response)).toEqual([{ delta: "Это " }, { delta: "API." }, { done: true }]);
    expect(seen?.messages).toEqual(ask.messages);
    expect(seen?.system).toContain("n1 · прямоугольник «API»");
    expect(seen?.system).toContain("Выделено: n1.");
    // Viewers get no edits.
    expect(seen?.system).not.toContain("<edits>");
  });

  it("lets editors' agent propose edits", async () => {
    let seen: ChatRequest | undefined;
    const request = setup(
      "editor",
      fakeAgent(async function* (req) {
        seen = req;
        yield "";
      }),
    );
    await (await request("POST", PATH, ask)).text();
    expect(seen?.system).toContain("<edits>");
  });

  it("passes the vendor's error on as a line", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const request = setup(
      "editor",
      fakeAgent(async function* () {
        yield* [];
        throw new LlmError(401, "invalid x-api-key");
      }),
    );
    expect(await lines(await request("POST", PATH, ask))).toEqual([
      { error: { code: "agent_upstream", message: "invalid x-api-key", status: 401 } },
    ]);
  });

  it("refuses when off, for strangers, for other pages and for bad conversations", async () => {
    expect((await setup("owner")("POST", PATH, ask)).status).toBe(503);
    const agent = fakeAgent(async function* () {});
    expect((await setup(null, agent)("POST", PATH, ask)).status).toBe(404);
    const other = PATH.replace(PAGE, "1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
    expect((await setup("owner", agent)("POST", other, ask)).status).toBe(404);
    const lastIsAnswer = { messages: [{ role: "assistant", text: "x" }] };
    expect((await setup("owner", agent)("POST", PATH, lastIsAnswer)).status).toBe(400);
  });
});
