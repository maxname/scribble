import { crc32 } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inputBound } from "../agent/cost.ts";
import { type AgentLimiter, type AgentLimits, memoryLimiter } from "../agent/limits.ts";
import type { ChatRequest, ChatStream } from "../agent/llm.ts";
import { LlmError, MAX_OUTPUT_TOKENS } from "../agent/llm.ts";
import type { Role } from "../permissions.ts";
import { createApp } from "./app.ts";
import type { AgentDeps } from "./routes/agent.ts";
import type { ApiStore } from "./store.ts";

const PID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const PAGE = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const PATH = `/api/projects/${PID}/pages/${PAGE}/agent`;
// Another project's page (the fake store has the page in every project).
const OTHER_PATH = `/api/projects/9c8b7a6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d/pages/${PAGE}/agent`;

// Saved conversations of the fake store, by id.
const saved = new Map<
  string,
  { projectId: string; userId: string; title: string; messages: unknown[]; revision?: number }
>();

const ME = { id: "u", name: "u", email: "u@x" };

function setup(role: Role | null, agent?: AgentDeps, user = ME) {
  const store = {
    upsertUser: async () => {},
    getProjectRole: async () => role,
    getPage: async (_: string, id: string) => (id === PAGE ? { id, name: "Page 1" } : null),
    listComponents: async () => [
      { id: "c1", name: "Postgres", master: { id: "m", type: "shape", kind: "database" } },
    ],
    listConversations: async (projectId: string, filter: { userId?: string }) =>
      [...saved.entries()]
        .filter(([, item]) => item.projectId === projectId)
        .filter(([, item]) => !filter.userId || item.userId === filter.userId)
        .map(([id, item]) => ({ id, title: item.title, messages: item.messages.length })),
    getConversation: async (projectId: string, id: string) => {
      const item = saved.get(id);
      return item && item.projectId === projectId
        ? { id, title: item.title, content: item.messages, revision: item.revision ?? 1 }
        : null;
    },
    // As the database does it: the stored conversation changed atomically,
    // when the save is based on its revision.
    saveConversation: async (
      input: { id: string; projectId: string; userId: string; revision: number },
      change: (stored: { title: string; messages: unknown[]; revision: number } | null) => {
        title: string;
        messages: unknown[];
      },
    ) => {
      const item = saved.get(input.id);
      if (item && item.projectId !== input.projectId) return { status: "missing" };
      const revision = item ? (item.revision ?? 1) : 0;
      if (input.revision !== revision) return { status: "conflict", revision };
      const next = change(item ? { ...item, revision } : null);
      saved.set(input.id, {
        projectId: input.projectId,
        userId: item?.userId ?? input.userId,
        title: next.title,
        messages: next.messages,
        revision: revision + 1,
      });
      return { status: "saved", revision: revision + 1 };
    },
    deleteConversation: async (projectId: string, userId: string, id: string) => {
      const item = saved.get(id);
      return item?.projectId === projectId && item.userId === userId && saved.delete(id);
    },
  } as unknown as ApiStore;
  const app = createApp({
    verifyToken: async () => user,
    store,
    notifier: { closeDocuments: vi.fn() },
    corsOrigins: [],
    ...(agent && { agent }),
  });
  return (method: string, path: string, body?: unknown, signal?: AbortSignal) =>
    app.request(path, {
      method,
      headers: { Authorization: "Bearer t", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      ...(signal && { signal }),
    });
}

const UNLIMITED: AgentLimits = {
  perMinute: 0,
  maxConcurrent: 0,
  dailyTokensPerProject: 0,
  dailyTokensPerUser: 0,
  dailyTokensTotal: 0,
};

// A PNG's signature and header (all the server reads of it), base64.
function png(width: number, height: number) {
  const header = Buffer.alloc(17);
  header.write("IHDR", 0, "ascii");
  header.writeUInt32BE(width, 4);
  header.writeUInt32BE(height, 8);
  header[12] = 8;
  header[13] = 6;
  const chunk = Buffer.alloc(25);
  chunk.writeUInt32BE(13, 0);
  header.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(header), 21);
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk]).toString("base64");
}

function fakeAgent(
  chat: (request: ChatRequest) => AsyncIterable<string>,
  more: Partial<AgentDeps> = {},
): AgentDeps {
  return {
    provider: "anthropic",
    model: "m",
    chat,
    readPage: async () => [
      { id: "n1", type: "rect", x: 0, y: 0, width: 10, height: 10, text: "API" },
      {
        id: "n2",
        type: "rect",
        x: 20,
        y: 0,
        width: 10,
        height: 10,
        componentRef: "c1",
        text: "old",
      },
    ],
    limiter: memoryLimiter(UNLIMITED),
    ...more,
  };
}

const lines = async (response: Response) =>
  (await response.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));

const ask = { messages: [{ role: "user", text: "Что тут?" }], selection: ["n1"] };

describe("agent routes", () => {
  // Each answer logs a line with its usage.
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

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
    // An instance as its component shows it.
    const instance = seen?.system.split("\n").find((line) => line.includes("n2 ·"));
    expect(instance).toContain("database");
    expect(instance).toContain("компонент «Postgres»");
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
    const shot = png(1568, 900);
    const picture = {
      messages: [
        {
          role: "user",
          text: "Сверь",
          attachments: [{ name: "shot.png", image: { mime: "image/png", data: shot } }],
        },
      ],
    };
    await (await request("POST", PATH, picture)).text();
    expect(seen?.messages).toEqual([
      {
        role: "user",
        text: "Сверь\n\n(Прикреплены картинки: «shot.png».)",
        images: [{ mime: "image/png", data: shot }],
      },
    ]);
    const withPicture = (mime: string, data: string) => ({
      messages: [
        { role: "user", text: "x", attachments: [{ name: "a.png", image: { mime, data } }] },
      ],
    });
    const refused = async (body: unknown) => {
      const response = await request("POST", PATH, body);
      return {
        status: response.status,
        error: ((await response.json()) as { error: unknown }).error,
      };
    };
    expect((await request("POST", PATH, withPicture("image/png", "не base64"))).status).toBe(400);
    // What it may cost is known from its size, so a picture's header must
    // read, match its type and stay within what the browser scales it to.
    for (const body of [
      withPicture("image/png", "AAAA"),
      withPicture("image/jpeg", shot),
      withPicture("image/png", png(1569, 10)),
      withPicture("image/png", png(10, 4000)),
    ]) {
      expect(await refused(body)).toMatchObject({
        status: 400,
        error: { code: "validation", details: { field: "messages" } },
      });
    }
    expect((await refused(withPicture("image/png", png(1569, 10)))).error).toMatchObject({
      message: "Картинка больше 1568 px по длинной стороне — прикрепите её заново",
    });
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
      revision: 0,
      messages: [
        { id: "m1", role: "user", text: "Что тут?", author: { id: "u", name: "u" }, at: 1 },
        { id: "m2", role: "assistant", text: "API.", decision: "applied", proposal: { edits: [] } },
      ],
    };
    const created = await request("PUT", put, body);
    expect(created.status).toBe(200);
    expect(await created.json()).toEqual({ revision: 1 });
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
    const read = await (await request("GET", `${list}/${id}`)).json();
    expect(read.revision).toBe(1);
    expect(read.content.map((message: { text: string }) => message.text)).toEqual([
      "Что тут?",
      "API.",
    ]);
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

  describe("shared history", () => {
    const id = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const put = `/api/projects/${PID}/pages/${PAGE}/agent/conversations/${id}`;
    const get = `/api/projects/${PID}/agent/conversations/${id}`;
    const owner = { id: "sub-oleg", name: "Олег", email: "oleg@x" };
    const viewer = { id: "sub-vera", name: "Вера", email: "vera@x" };
    const proposal = { edits: [{ op: "delete", id: "n1" }], ids: {}, skipped: 0 };
    const question = {
      id: "q1",
      role: "user",
      text: "Удали n1",
      author: { id: owner.id, name: owner.name },
      at: 1,
    };
    const answer = { id: "a1", role: "assistant", text: "Удалил.", proposal, decision: "applied" };
    const created = { title: "Удали n1", revision: 0, messages: [question, answer] };
    const content = async (request: ReturnType<typeof setup>) =>
      (await (await request("GET", get)).json()) as {
        revision: number;
        content: Record<string, unknown>[];
      };

    it("signs a new question with the caller and the server's time", async () => {
      saved.clear();
      const before = Date.now();
      // A viewer claims the owner asked it.
      const request = setup("viewer", undefined, viewer);
      expect((await request("PUT", put, created)).status).toBe(200);
      const [asked] = (await content(request)).content;
      expect(asked?.author).toEqual({ id: viewer.id, name: viewer.name });
      expect(asked?.at).toBeGreaterThanOrEqual(before);
    });

    it("keeps what was said as stored, whoever saves it next", async () => {
      saved.clear();
      await setup("owner", undefined, owner)("PUT", put, created);
      const request = setup("viewer", undefined, viewer);
      const rewritten = {
        title: "Переписано",
        revision: 1,
        messages: [
          { ...question, text: "Удали всё", author: { id: viewer.id, name: viewer.name } },
          { ...answer, text: "Удалил всё." },
        ],
      };
      expect((await request("PUT", put, rewritten)).status).toBe(200);
      const after = await content(request);
      expect(after.revision).toBe(2);
      expect(after.content[0]).toMatchObject({ text: "Удали n1", author: { id: owner.id } });
      expect(after.content[1]).toMatchObject({ text: "Удалил." });
      expect(saved.get(id)?.title).toBe("Удали n1");
      // Leaving stored messages out or reordering them changes nothing.
      expect((await request("PUT", put, { title: "", revision: 2, messages: [] })).status).toBe(
        200,
      );
      const reversed = { title: "", revision: 3, messages: [answer, question] };
      expect((await request("PUT", put, reversed)).status).toBe(200);
      expect((await content(request)).content.map((message) => message.id)).toEqual(["q1", "a1"]);
    });

    it("signs a rollback with whoever rolled back", async () => {
      saved.clear();
      await setup("owner", undefined, owner)("PUT", put, created);
      const request = setup("editor", undefined, viewer);
      const rolledBack = {
        ...answer,
        decision: "rolledback",
        rolledBack: [0],
        rollback: { by: "Олег", at: "2020-01-01T00:00:00.000Z" },
      };
      await request("PUT", put, { title: "", revision: 1, messages: [question, rolledBack] });
      const [, done] = (await content(request)).content;
      expect(done).toMatchObject({ decision: "rolledback", rollback: { by: "Вера" } });
      expect(done?.rollback).not.toMatchObject({ at: "2020-01-01T00:00:00.000Z" });
    });

    it("refuses a conversation that would be empty or carry too much", async () => {
      saved.clear();
      const request = setup("owner", undefined, owner);
      const lone = { title: "", revision: 0, messages: [answer] };
      expect((await request("PUT", put, lone)).status).toBe(400);
      const files = (n: number) =>
        Array.from({ length: n }, (_, i) => ({ name: `${i}.txt`, text: "x".repeat(100_000) }));
      const first = { ...question, attachments: files(5) };
      expect(
        (await request("PUT", put, { title: "", revision: 0, messages: [first] })).status,
      ).toBe(200);
      // Each save fits, the conversation they make would not.
      const more = { id: "q2", role: "user", text: "И это", attachments: files(2) };
      const response = await request("PUT", put, { title: "", revision: 1, messages: [more] });
      expect(response.status).toBe(400);
      expect((await response.json()).error.message).toBe("Вложения слишком большие");
    });

    it("refuses a save based on an older revision", async () => {
      saved.clear();
      expect((await setup("owner", undefined, owner)("PUT", put, created)).status).toBe(200);
      const stale = await setup("viewer", undefined, viewer)("PUT", put, created);
      expect(stale.status).toBe(409);
      expect(await stale.json()).toEqual({
        error: {
          code: "conversation_conflict",
          message: expect.any(String),
          details: { revision: 1 },
        },
      });
    });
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

  describe("cost", () => {
    const refusal = async (response: Response) => ({
      status: response.status,
      retryAfter: response.headers.get("retry-after"),
      error: ((await response.json()) as { error: unknown }).error,
    });
    const answered = async function* () {
      yield "Да.";
    };

    it("turns a user away after N questions a minute, viewers too", async () => {
      const request = setup(
        "viewer",
        fakeAgent(answered, { limiter: memoryLimiter({ ...UNLIMITED, perMinute: 2 }) }),
      );
      for (let i = 0; i < 2; i++) await (await request("POST", PATH, ask)).text();
      expect(await refusal(await request("POST", PATH, ask))).toEqual({
        status: 429,
        retryAfter: "60",
        error: {
          code: "agent_rate_limited",
          message: expect.any(String),
          details: { retryAfter: 60, limit: 2 },
        },
      });
    });

    it("lets a user have N answers streaming at once", async () => {
      let finish: () => void = () => {};
      const held = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const request = setup(
        "viewer",
        fakeAgent(
          async function* () {
            await held;
            yield "Да.";
          },
          { limiter: memoryLimiter({ ...UNLIMITED, maxConcurrent: 1 }) },
        ),
      );
      const first = await request("POST", PATH, ask);
      expect(await refusal(await request("POST", PATH, ask))).toMatchObject({
        status: 429,
        error: { code: "agent_busy", details: { limit: 1 } },
      });
      finish();
      expect(await lines(first)).toEqual([{ delta: "Да." }, { done: true }]);
      expect((await request("POST", PATH, ask)).status).toBe(200);
    });

    // A limiter that remembers what each request reserved and settled at.
    const recorded = (limits: AgentLimits) => {
      const inner = memoryLimiter(limits);
      const reserved: number[] = [];
      const settled: number[] = [];
      const limiter: AgentLimiter = {
        async acquire(userId, projectId, tokens) {
          const slot = await inner.acquire(userId, projectId, tokens);
          if (!slot.ok) return slot;
          reserved.push(tokens);
          return {
            ok: true,
            settle: async (used) => {
              settled.push(used);
              await slot.settle(used);
            },
          };
        },
      };
      return { limiter, reserved, settled };
    };

    it("reserves an upper bound on the question and the answer's cap before asking the vendor", async () => {
      const { limiter, reserved } = recorded(UNLIMITED);
      let seen: ChatRequest | undefined;
      let reservedFirst = false;
      const request = setup(
        "viewer",
        fakeAgent(
          async function* (req) {
            seen = req;
            reservedFirst = reserved.length === 1;
            yield "Да.";
          },
          { limiter },
        ),
      );
      const shot = png(1200, 800);
      await (
        await request("POST", PATH, {
          messages: [
            {
              role: "user",
              text: "Что тут? 🙂",
              attachments: [{ name: "s.png", image: { mime: "image/png", data: shot } }],
            },
          ],
        })
      ).text();
      expect(reservedFirst).toBe(true);
      const sent = seen?.messages ?? [];
      // The instructions and the question as UTF-8 bytes (Cyrillic 2 a
      // letter, the emoji 4), the picture by its size, then the answer's cap.
      const text = sent[0]?.text ?? "";
      expect(text).toContain("Что тут? 🙂");
      expect(reserved).toEqual([
        inputBound({ provider: "anthropic", model: "m" }, seen?.system ?? "", [
          { text, images: [{ width: 1200, height: 800 }] },
        ]) + MAX_OUTPUT_TOKENS,
      ]);
      expect(reserved[0]).toBeGreaterThan(
        Buffer.byteLength(seen?.system ?? "") +
          Buffer.byteLength(text) +
          Math.ceil(1200 / 28) * Math.ceil(800 / 28) +
          MAX_OUTPUT_TOKENS,
      );
    });

    it("never lets questions at once spend more than the project's day", async () => {
      const info = vi.mocked(console.info);
      const { limiter, reserved, settled } = recorded({
        ...UNLIMITED,
        dailyTokensPerProject: 30_000,
      });
      let finish: () => void = () => {};
      const held = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const agent = fakeAgent(
        async function* ({ onUsage }) {
          onUsage?.({ input: 80 });
          await held;
          yield "Да.";
          onUsage?.({ input: 80, output: 30 });
          onUsage?.({ input: 80, output: 30, final: true });
        },
        { limiter },
      );
      const ann = setup("viewer", agent);
      const bob = setup("viewer", agent, { id: "b", name: "b", email: "b@x" });
      const first = await ann("POST", PATH, ask);
      // One answer's reservation fits the day, two do not: the second
      // member is turned away while the first answer runs, though nothing
      // is spent yet.
      expect(reserved[0]).toBeGreaterThan(15_000);
      expect(reserved[0]).toBeLessThanOrEqual(30_000);
      expect(await refusal(await bob("POST", PATH, ask))).toMatchObject({
        status: 429,
        error: { code: "agent_budget_exhausted", details: { limit: 30_000 } },
      });
      finish();
      expect(await lines(first)).toEqual([{ delta: "Да." }, { done: true }]);
      // Settled at what the vendor reported at the end; the rest is given back.
      expect(settled).toEqual([110]);
      expect(info).toHaveBeenCalledWith(
        `agent request: project=${PID} user=u provider=anthropic model=m input=80 output=30 reserved=${reserved[0]} charged=110`,
      );
      expect((await bob("POST", PATH, ask)).status).toBe(200);
    });

    it("turns a user away once their own day's tokens or everyone's are spent", async () => {
      // Answers that never say what they used: each is charged its whole
      // reservation (~17k here), so a second does not fit 30k.
      const agent = (limits: AgentLimits) =>
        fakeAgent(answered, { limiter: memoryLimiter(limits) });
      // Ann's own budget, over two projects (theirs is no limit here): a new
      // project brings no new budget.
      const ann = setup("viewer", agent({ ...UNLIMITED, dailyTokensPerUser: 30_000 }));
      expect((await ann("POST", PATH, ask)).status).toBe(200);
      expect(await refusal(await ann("POST", OTHER_PATH, ask))).toMatchObject({
        status: 429,
        retryAfter: expect.stringMatching(/^\d+$/),
        error: { code: "agent_user_budget_exhausted", details: { limit: 30_000 } },
      });
      // Everyone's budget, for another member too.
      const ours = agent({ ...UNLIMITED, dailyTokensTotal: 30_000 });
      expect((await setup("viewer", ours)("POST", PATH, ask)).status).toBe(200);
      const bob = setup("viewer", ours, { id: "b", name: "b", email: "b@x" });
      expect(await refusal(await bob("POST", OTHER_PATH, ask))).toMatchObject({
        status: 429,
        error: { code: "agent_total_budget_exhausted", details: { limit: 30_000 } },
      });
    });

    it("refuses a question bigger than a whole day's budget", async () => {
      const request = setup(
        "viewer",
        fakeAgent(answered, {
          limiter: memoryLimiter({ ...UNLIMITED, dailyTokensPerUser: 20_000 }),
        }),
      );
      const big = {
        messages: [
          { role: "user", text: "Сверь", attachments: [{ name: "a.txt", text: "я".repeat(5000) }] },
        ],
      };
      const response = await request("POST", PATH, big);
      expect(response.headers.get("retry-after")).toBeNull();
      expect({
        status: response.status,
        error: ((await response.json()) as { error: unknown }).error,
      }).toEqual({
        status: 413,
        error: {
          code: "agent_request_too_large",
          message: expect.any(String),
          details: { limit: 20_000, tokens: expect.any(Number) },
        },
      });
    });

    // The vendor stopped mid-answer, the answer was stopped, or it ended
    // without saying what it used: what it billed is unknown.
    const unknownEndings: [string, ChatStream][] = [
      [
        "fails mid-answer",
        async function* ({ onUsage }) {
          onUsage?.({ input: 80, output: 1 });
          yield "x".repeat(300);
          throw new LlmError(529, "Overloaded");
        },
      ],
      [
        "is refused by the vendor",
        // biome-ignore lint/correctness/useYield: refused before any answer
        async function* () {
          throw new LlmError(400, "bad request");
        },
      ],
      [
        "ends without saying what it used",
        async function* ({ onUsage }) {
          onUsage?.({ input: 80 });
          yield "x".repeat(300);
        },
      ],
      [
        "reports usage but never ends",
        async function* ({ onUsage }) {
          onUsage?.({ input: 80, output: 30 });
          yield "Да.";
        },
      ],
      [
        "ends with no usage at all",
        async function* ({ onUsage }) {
          yield "Да.";
          onUsage?.({ final: true });
        },
      ],
    ];
    for (const [ending, chat] of unknownEndings) {
      it(`keeps the whole reservation when the answer ${ending}`, async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const info = vi.mocked(console.info);
        const { limiter, reserved, settled } = recorded(UNLIMITED);
        const request = setup("viewer", fakeAgent(chat, { limiter }));
        await (await request("POST", PATH, ask)).text();
        // Never a guess from what streamed: the most it may have cost.
        expect(settled).toEqual([reserved[0]]);
        expect(info).toHaveBeenCalledWith(
          expect.stringMatching(/charged=\d+ \(usage unknown: reservation kept\)$/),
        );
      });
    }

    it("keeps the whole reservation when the member stops the answer", async () => {
      const { limiter, reserved, settled } = recorded(UNLIMITED);
      const app = setup(
        "viewer",
        fakeAgent(
          async function* ({ onUsage, signal }) {
            onUsage?.({ input: 80, output: 1 });
            yield "Нач";
            await new Promise((_, reject) =>
              signal?.addEventListener("abort", () => reject(signal.reason)),
            );
          },
          { limiter },
        ),
      );
      const stop = new AbortController();
      const response = await app("POST", PATH, ask, stop.signal);
      const reader = response.body?.getReader();
      await reader?.read();
      stop.abort();
      await reader?.cancel().catch(() => {});
      await vi.waitFor(() => expect(settled).toHaveLength(1));
      expect(settled).toEqual([reserved[0]]);
    });

    it("charges what the vendor reports past the bound, and says so", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { limiter, reserved, settled } = recorded(UNLIMITED);
      const request = setup(
        "viewer",
        fakeAgent(
          async function* ({ onUsage }) {
            yield "Да.";
            onUsage?.({ input: 1_000_000, output: 30, final: true });
          },
          { limiter },
        ),
      );
      await (await request("POST", PATH, ask)).text();
      expect(settled).toEqual([1_000_030]);
      expect(settled[0]).toBeGreaterThan(reserved[0] ?? 0);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("agent usage over its bound"));
    });

    it("leaves the reservation counted when settling fails", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const inner = memoryLimiter({ ...UNLIMITED, dailyTokensPerProject: 30_000 });
      const limiter: AgentLimiter = {
        async acquire(userId, projectId, tokens) {
          const slot = await inner.acquire(userId, projectId, tokens);
          return slot.ok
            ? {
                ok: true,
                settle: async () => {
                  throw new Error("redis is down");
                },
              }
            : slot;
        },
      };
      const request = setup("viewer", fakeAgent(answered, { limiter }));
      expect(await lines(await request("POST", PATH, ask))).toEqual([
        { delta: "Да." },
        { done: true },
      ]);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("agent usage settlement unconfirmed"),
        expect.any(Error),
      );
      expect(await refusal(await request("POST", PATH, ask))).toMatchObject({
        status: 429,
        error: { code: "agent_budget_exhausted" },
      });
    });

    it("stops an answer that takes too long", async () => {
      let aborted = false;
      const { limiter, reserved, settled } = recorded(UNLIMITED);
      const request = setup(
        "viewer",
        fakeAgent(
          async function* ({ signal }) {
            yield "Нач";
            await new Promise((_, reject) =>
              signal?.addEventListener("abort", () => {
                aborted = true;
                reject(signal.reason);
              }),
            );
          },
          { maxStreamMs: 20, limiter },
        ),
      );
      expect(await lines(await request("POST", PATH, ask))).toEqual([
        { delta: "Нач" },
        { error: { code: "agent_timeout", message: expect.any(String) } },
      ]);
      expect(aborted).toBe(true);
      // Charged its whole reservation: what it used is unknown.
      expect(settled).toEqual([reserved[0]]);
    });
  });
});
