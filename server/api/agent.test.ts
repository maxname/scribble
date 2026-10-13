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

// Saved conversations of the fake store, by id.
const saved = new Map<
  string,
  { projectId: string; userId: string; title: string; messages: unknown[] }
>();

function setup(role: Role | null, agent?: AgentDeps) {
  const store = {
    upsertUser: async () => {},
    getProjectRole: async () => role,
    getPage: async (_: string, id: string) => (id === PAGE ? { id, name: "Page 1" } : null),
    listConversations: async (projectId: string, filter: { userId?: string }) =>
      [...saved.entries()]
        .filter(([, item]) => item.projectId === projectId)
        .filter(([, item]) => !filter.userId || item.userId === filter.userId)
        .map(([id, item]) => ({ id, title: item.title, messages: item.messages.length })),
    getConversation: async (projectId: string, id: string) => {
      const item = saved.get(id);
      return item && item.projectId === projectId
        ? { id, title: item.title, content: item.messages }
        : null;
    },
    saveConversation: async (input: {
      id: string;
      projectId: string;
      userId: string;
      title: string;
      messages: unknown[];
    }) => {
      const item = saved.get(input.id);
      if (item && item.projectId !== input.projectId) return false;
      saved.set(input.id, { ...input, userId: item?.userId ?? input.userId });
      return true;
    },
    deleteConversation: async (projectId: string, userId: string, id: string) => {
      const item = saved.get(id);
      return item?.projectId === projectId && item.userId === userId && saved.delete(id);
    },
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
    expect(seen?.system).not.toContain("<edits");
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
    expect(seen?.system).toContain("<edits step=");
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

  it("sends attached files after the question", async () => {
    let seen: ChatRequest | undefined;
    const request = setup(
      "viewer",
      fakeAgent(async function* (req) {
        seen = req;
        yield "";
      }),
    );
    const withFile = {
      messages: [
        {
          role: "user",
          text: "Сверь",
          attachments: [{ name: "compose.yml", text: "services: {}" }],
        },
      ],
    };
    await (await request("POST", PATH, withFile)).text();
    expect(seen?.messages).toEqual([
      {
        role: "user",
        text: 'Сверь\n\n<attachment name="compose.yml">\nservices: {}\n</attachment>',
      },
    ]);
    const picture = {
      messages: [
        {
          role: "user",
          text: "Сверь",
          attachments: [{ name: "shot.png", image: { mime: "image/png", data: "iVBORw0K" } }],
        },
      ],
    };
    await (await request("POST", PATH, picture)).text();
    expect(seen?.messages).toEqual([
      {
        role: "user",
        text: "Сверь\n\n(Прикреплены картинки: «shot.png».)",
        images: [{ mime: "image/png", data: "iVBORw0K" }],
      },
    ]);
    const broken = {
      messages: [
        {
          role: "user",
          text: "x",
          attachments: [{ name: "a.png", image: { mime: "image/png", data: "не base64" } }],
        },
      ],
    };
    expect((await request("POST", PATH, broken)).status).toBe(400);
    const tooMany = {
      messages: [
        {
          role: "user",
          text: "x",
          attachments: Array.from({ length: 4 }, (_, i) => ({
            name: `${i}.png`,
            image: { mime: "image/png", data: "AAAA" },
          })),
        },
        { role: "assistant", text: "ok" },
        {
          role: "user",
          text: "y",
          attachments: Array.from({ length: 3 }, (_, i) => ({
            name: `${i}.png`,
            image: { mime: "image/png", data: "AAAA" },
          })),
        },
      ],
    };
    expect((await request("POST", PATH, tooMany)).status).toBe(400);
    const huge = {
      messages: [
        { role: "user", text: "x", attachments: [{ name: "a", text: "y".repeat(100_001) }] },
      ],
    };
    expect((await request("POST", PATH, huge)).status).toBe(400);
  });

  it("keeps the project's conversations for every member", async () => {
    saved.clear();
    const request = setup("viewer");
    const list = `/api/projects/${PID}/agent/conversations`;
    const id = "9a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const put = `/api/projects/${PID}/pages/${PAGE}/agent/conversations/${id}`;
    const body = {
      title: "Что тут?",
      outcome: "edits",
      edits: 1,
      messages: [
        { id: "m1", role: "user", text: "Что тут?", author: { id: "u", name: "u" }, at: 1 },
        { id: "m2", role: "assistant", text: "API.", decision: "applied", proposal: { edits: [] } },
      ],
    };
    expect((await request("PUT", put, body)).status).toBe(204);
    // Someone else's conversation in this project is listed and readable.
    saved.set("8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", {
      projectId: PID,
      userId: "other",
      title: "Чужой",
      messages: [],
    });
    expect(
      (await (await request("GET", list)).json()).map((c: { title: string }) => c.title),
    ).toEqual(["Что тут?", "Чужой"]);
    expect(await (await request("GET", `${list}?mine=1`)).json()).toEqual([
      { id, title: "Что тут?", messages: 2 },
    ]);
    expect((await (await request("GET", `${list}/${id}`)).json()).content).toEqual(body.messages);
    // Only the author deletes.
    expect((await request("DELETE", `${list}/8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d`)).status).toBe(
      404,
    );
    expect((await request("DELETE", `${list}/${id}`)).status).toBe(204);
    // A conversation of another project keeps its id.
    saved.set(id, { projectId: "elsewhere", userId: "u", title: "", messages: [] });
    expect((await request("PUT", put, body)).status).toBe(404);
    expect((await request("GET", `${list}/${id}`)).status).toBe(404);
    expect((await request("PUT", put, { title: "x", messages: [{}] })).status).toBe(400);
    expect((await setup(null)("GET", list)).status).toBe(404);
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
