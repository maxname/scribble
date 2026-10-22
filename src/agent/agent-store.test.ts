import { META, migratePage, PAGE_SCHEMA, pageSchema, SCHEMA_KEY } from "@shared/page-schema";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { type ApiClient, ApiError } from "@/api/client";
import { addNode, NODES, readNodes, updateNodeText } from "@/canvas/doc";
import type { OpenPage } from "@/collab/open-page";
import {
  type AgentMessage,
  type Applier,
  canRollBack,
  currentPageSchema,
  keepsConversation,
  loadedMessages,
  outgoing,
  pendingAsk,
  reapplyBlocked,
  registerApplier,
  STALE_EDITS,
  savedMessages,
  setPageOpener,
  upstreamMessage,
  useAgent,
} from "./agent-store";
import { type AgentEdit, type Proposal, rollbackEdits, writeEdits } from "./edits";

// A streamed answer under the test's control: `send` hands over a piece,
// `end` finishes it; the conversation's saves are kept in `saves`.
function streamed() {
  let onLine: (line: unknown) => void = () => {};
  let finish: () => void = () => {};
  const saves: AgentMessage[][] = [];
  const api = {
    postLines: (
      _path: string,
      _body: unknown,
      callback: (line: unknown) => void,
      signal?: AbortSignal,
    ) => {
      onLine = callback;
      return new Promise<void>((resolve, reject) => {
        finish = resolve;
        signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      });
    },
    put: async (_path: string, body: { messages: AgentMessage[] }) => {
      saves.push(structuredClone(body.messages));
      return { revision: saves.length };
    },
  } as unknown as ApiClient;
  return {
    api,
    saves,
    send: (delta: string) => onLine({ delta }),
    end: async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

// The canvas' applier, on a plain document.
function docApplier(doc: Y.Doc, writes: AgentEdit[] = []): Applier {
  return {
    doc,
    write: (edits, ids, first) => {
      writes.push(...edits);
      return writeEdits(doc, edits, ids, {}, first);
    },
    rollback: (records) => rollbackEdits(doc, records),
    show() {},
  };
}

const lastAnswer = (pageId: string) => useAgent.getState().conversations[pageId]?.at(-1);

// Lets the promises that are due run.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// An editor's way to the page when it is not on the canvas.
const background = { token: () => "token", style: () => ({}) };
// An edits block adding a block named `key`.
const block = (key: string) =>
  `<edits>[{"op":"add","key":"${key}","type":"rect","x":0,"y":0,"width":64,"height":64,"text":"${key}"}]</edits>\n`;
const texts = (doc: Y.Doc | undefined) => (doc ? readNodes(doc).map((node) => node.text) : []);

const proposal: Proposal = { edits: [{ op: "delete", id: "a" }], ids: {}, skipped: 0 };

describe("outgoing", () => {
  it("skips empty answers, joins same-role neighbours and starts with the user", () => {
    expect(
      outgoing([
        { id: "0", role: "assistant", text: "привет" },
        { id: "1", role: "user", text: "Что тут?" },
        { id: "2", role: "assistant", text: "", error: "Остановлено." },
        { id: "3", role: "user", text: "Ещё раз" },
        { id: "4", role: "assistant", text: "Ответ" },
        { id: "5", role: "user", text: "Спасибо" },
      ]),
    ).toEqual([
      { role: "user", text: "Что тут?\n\nЕщё раз" },
      { role: "assistant", text: "Ответ" },
      { role: "user", text: "Спасибо" },
    ]);
  });
});

describe("proposals", () => {
  it("tells the model what became of its edits", () => {
    expect(
      outgoing([
        { id: "1", role: "user", text: "Удали" },
        { id: "2", role: "assistant", text: "Удаляю.", proposal, decision: "applied" },
        { id: "3", role: "user", text: "И ещё" },
        { id: "4", role: "assistant", text: "Удаляю.", proposal, decision: "rejected" },
        { id: "5", role: "user", text: "Ладно" },
      ]).map((message) => message.text),
    ).toEqual([
      "Удали",
      "Удаляю.\n\n(Эти правки применены.)",
      "И ещё",
      "Удаляю.\n\n(Пользователь отклонил эти правки.)",
      "Ладно",
    ]);
  });

  it("finds the question still waiting", () => {
    expect(pendingAsk(undefined)).toBeNull();
    const asked = {
      id: "2",
      role: "assistant" as const,
      text: '<ask step="1">Так?\n>> Да\n</ask>',
    };
    expect(pendingAsk([asked])?.ask).toEqual({ step: 1, question: "Так?", options: ["Да"] });
    expect(pendingAsk([asked, { id: "3", role: "user", text: "Да" }])).toBeNull();
  });
});

describe("an answer that does not come", () => {
  const ask = (api: ApiClient, pageId: string) =>
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: false });

  it("says which limit the server hit and when to ask again", async () => {
    const api = {
      postLines: async () => {
        throw new ApiError(429, "agent_rate_limited", "too many", undefined, {
          retryAfter: 30,
          limit: 10,
        });
      },
      put: async () => ({ revision: 1 }),
    } as unknown as ApiClient;
    ask(api, "limited-page");
    await settle();
    expect(lastAnswer("limited-page")).toMatchObject({
      streaming: false,
      error: "Слишком много вопросов агенту: не больше 10 в минуту. Спросите снова через 30 с.",
    });
  });

  it("says when the server stopped an answer that took too long", async () => {
    let onLine: (line: unknown) => void = () => {};
    const api = {
      postLines: async (_path: string, _body: unknown, callback: (line: unknown) => void) => {
        onLine = callback;
        onLine({ delta: "Сначала" });
        onLine({ error: { code: "agent_timeout", message: "the answer took too long" } });
      },
      put: async () => ({ revision: 1 }),
    } as unknown as ApiClient;
    ask(api, "timeout-page");
    await settle();
    expect(lastAnswer("timeout-page")).toMatchObject({
      text: "Сначала",
      error: "Агент отвечал дольше 5 минут, ответ остановлен. Попробуйте разбить вопрос на части.",
    });
  });
});

describe("upstreamMessage", () => {
  it("explains the common refusals", () => {
    expect(upstreamMessage(400, "Your credit balance is too low")).toMatch(/средства/);
    expect(upstreamMessage(401, "invalid x-api-key")).toMatch(/ключ/);
    expect(upstreamMessage(429, "rate")).toMatch(/минуту/);
    expect(upstreamMessage(500, "boom")).toBe("Модель вернула ошибку: boom");
  });
});

describe("attachments and saving", () => {
  const file = (name: string, size: number) => ({ name, text: "x".repeat(size) });

  it("sends files with their question, leaving out the oldest when too big", () => {
    const sent = outgoing([
      { id: "1", role: "user", text: "Старое", attachments: [file("old.yml", 250_000)] },
      { id: "2", role: "assistant", text: "Ок" },
      { id: "3", role: "user", text: "Новое", attachments: [file("new.tf", 100_000)] },
    ]);
    expect(sent[0]).toEqual({
      role: "user",
      text: "Старое\n\n(Файлы «old.yml» не отправлены: диалог слишком большой.)",
    });
    expect(sent[2]?.attachments?.map((f) => f.name)).toEqual(["new.tf"]);
  });

  it("saves finished messages and reads them back checked, nothing left pending", () => {
    const saved = savedMessages([
      { id: "1", role: "user", text: "Удали", attachments: [file("a.yml", 3)] },
      { id: "2", role: "assistant", text: "Удаляю.", proposal, decision: "pending" },
      { id: "3", role: "assistant", text: "…", streaming: true },
    ]);
    expect(saved).toHaveLength(2);
    expect(loadedMessages([...saved, { role: "robot" }, "junk"])).toEqual([
      { id: "1", role: "user", text: "Удали", attachments: [file("a.yml", 3)], restored: true },
      {
        id: "2",
        role: "assistant",
        text: "Удаляю.",
        proposal,
        decision: "dropped",
        restored: true,
      },
    ]);
  });

  const picture = (name: string, data = "AAAA") => ({
    name,
    image: { mime: "image/png" as const, data },
  });

  it("sends the newest pictures that still have their data", () => {
    const messages: AgentMessage[] = Array.from({ length: 4 }, (_, i) => [
      {
        id: `u${i}`,
        role: "user" as const,
        text: `Вопрос ${i}`,
        attachments: [picture(`${i}a.png`), picture(`${i}b.png`)],
      },
      { id: `a${i}`, role: "assistant" as const, text: "Ответ" },
    ]).flat();
    messages[6] = {
      ...(messages[6] as AgentMessage),
      attachments: [picture("old.png", ""), picture("3b.png")],
    };
    const sent = outgoing(messages);
    const names = sent.flatMap((m) => m.attachments?.map((f) => f.name) ?? []);
    expect(names).toEqual(["0a.png", "1a.png", "1b.png", "2a.png", "2b.png", "3b.png"]);
    expect(sent[0]?.text).toContain("«0b.png» не отправлены");
    expect(sent[6]?.text).toContain("«old.png» не отправлены");
  });

  it("keeps the data of the newest pictures only when saving", () => {
    const messages = Array.from({ length: 4 }, (_, i) => ({
      id: `u${i}`,
      role: "user" as const,
      text: "?",
      attachments: [picture(`${i}a.png`), picture(`${i}b.png`)],
    }));
    const kept = savedMessages(messages).flatMap((m) =>
      (m.attachments ?? []).map((f) => ("image" in f && f.image.data ? f.name : `-${f.name}`)),
    );
    expect(kept).toEqual([
      "-0a.png",
      "-0b.png",
      "1a.png",
      "1b.png",
      "2a.png",
      "2b.png",
      "3a.png",
      "3b.png",
    ]);
  });
});

describe("answers' edits", () => {
  it("counts only the edits written on the page", async () => {
    const pageId = "count-page";
    const doc = new Y.Doc();
    const unmount = registerApplier(pageId, docApplier(doc));
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true });
    send(
      '<edits>[{"op":"add","key":"a","type":"rect","x":0,"y":0,"width":64,"height":64},' +
        '{"op":"set","id":"deadbeef","text":"?"},{"op":"set","id":"a","text":"A"}]</edits>',
    );
    await end();
    unmount();
    const answer = lastAnswer(pageId);
    expect(answer?.proposal?.edits.map((edit) => edit.op)).toEqual(["add", "set"]);
    expect(answer?.proposal?.skipped).toBe(1);
    expect(readNodes(doc).map((node) => node.text)).toEqual(["A"]);
  });

  it("counts a block of invalid edits only as skipped, nothing applied", async () => {
    const pageId = "invalid-page";
    const doc = new Y.Doc();
    const unmount = registerApplier(pageId, docApplier(doc));
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true });
    send('<edits>[{"op":"add","key":"a","type":"rect","text":"Кэш"}]</edits>');
    await end();
    unmount();
    const answer = lastAnswer(pageId);
    expect(answer?.proposal).toMatchObject({ edits: [], skipped: 1 });
    expect(answer?.decision).toBe("dropped");
    expect(readNodes(doc)).toEqual([]);
  });

  it("rolls back what nobody changed since and tells what it left", async () => {
    const pageId = "rollback-page";
    const doc = new Y.Doc();
    addNode(doc, { type: "rect", x: 0, y: 0, width: 64, height: 64, text: "Nginx" }, "nginx-id");
    const unmount = registerApplier(pageId, docApplier(doc));
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true });
    send(
      '<edits>[{"op":"set","id":"nginx-id","text":"Ingress"},' +
        '{"op":"add","key":"db","type":"rect","x":160,"y":0,"width":64,"height":64,"text":"БД"},' +
        '{"op":"connect","from":"nginx-id","to":"db"}]</edits>',
    );
    await end();
    const id = lastAnswer(pageId)?.id as string;
    updateNodeText(doc, "nginx-id", "Ingress 2");
    // The new block's row: its line goes with it.
    useAgent.getState().rollBack(pageId, id, "Ирина", [1]);
    expect(lastAnswer(pageId)).toMatchObject({ rolledBack: [1, 2], decision: "partial" });
    expect(readNodes(doc).map((node) => node.text)).toEqual(["Ingress 2"]);
    // The renamed block was renamed again since: it stays, and the card says so.
    useAgent.getState().rollBack(pageId, id, "Ирина");
    const answer = lastAnswer(pageId);
    expect(answer).toMatchObject({ rolledBack: [1, 2], decision: "partial" });
    expect(answer?.lastRollback).toEqual({
      tried: 1,
      reverted: 0,
      conflicts: [{ name: "Ingress 2", reason: "changed" }],
    });
    expect(canRollBack(id)).toBe(true);
    expect(readNodes(doc).map((node) => node.text)).toEqual(["Ingress 2"]);
    expect(
      savedMessages(useAgent.getState().conversations[pageId] ?? []).at(-1),
    ).not.toHaveProperty("lastRollback");
    unmount();
  });

  it("applies a rolled back answer again", async () => {
    const pageId = "reapply-page";
    const doc = new Y.Doc();
    const unmount = registerApplier(pageId, docApplier(doc));
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true });
    send(
      '<edits>[{"op":"add","key":"a","type":"rect","x":0,"y":0,"width":64,"height":64,"text":"A"},' +
        '{"op":"add","key":"b","type":"rect","x":160,"y":0,"width":64,"height":64,"text":"B"},' +
        '{"op":"connect","from":"a","to":"b"}]</edits>',
    );
    await end();
    const id = lastAnswer(pageId)?.id as string;
    useAgent.getState().rollBack(pageId, id, "Ирина");
    expect(readNodes(doc)).toEqual([]);
    expect(lastAnswer(pageId)?.decision).toBe("rolledback");
    useAgent.getState().reapply(pageId, id);
    expect(readNodes(doc).map((node) => node.type)).toEqual(["rect", "rect", "line"]);
    expect(lastAnswer(pageId)).toMatchObject({ decision: "applied", rolledBack: [] });
    useAgent.getState().rollBack(pageId, id, "Ирина");
    expect(readNodes(doc)).toEqual([]);
    unmount();
  });
});

// The page schema (shared/page-schema.ts) the edits were made for: an
// answer is applied again only on a page at it.
describe("answers' edits and the page schema", () => {
  const stamped = (schema: number) => {
    const doc = new Y.Doc();
    doc.getMap(META).set(SCHEMA_KEY, schema);
    return doc;
  };
  const two =
    '<edits>[{"op":"add","key":"a","type":"rect","x":0,"y":0,"width":64,"height":64,"text":"A"},' +
    '{"op":"add","key":"b","type":"rect","x":160,"y":0,"width":64,"height":64,"text":"B"}]</edits>';

  it("records the schema of the page the edits were written into", async () => {
    const pageId = "schema-recorded";
    const unmount = registerApplier(pageId, docApplier(stamped(PAGE_SCHEMA)));
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true });
    send(two);
    await end();
    unmount();
    const answer = lastAnswer(pageId);
    expect(answer?.proposal?.schema).toBe(PAGE_SCHEMA);
    expect(reapplyBlocked(answer as AgentMessage, PAGE_SCHEMA)).toBeNull();
    // Saved with it, and read back with it.
    const saved = savedMessages(useAgent.getState().conversations[pageId] ?? []);
    expect(loadedMessages(saved).at(-1)?.proposal?.schema).toBe(PAGE_SCHEMA);
  });

  it("counts answers from before schemas were recorded as made for schema 0", () => {
    const [old] = loadedMessages([
      { id: "a", role: "assistant", text: "", proposal, decision: "rolledback" },
    ]);
    expect(old?.proposal).not.toHaveProperty("schema");
    expect(reapplyBlocked(old as AgentMessage, 0)).toBeNull();
    expect(reapplyBlocked(old as AgentMessage, 1)).toBe(STALE_EDITS);
    expect(STALE_EDITS).toBe("Правки сделаны для прежней версии страницы");
  });

  it("takes the open page's schema once synced, this tab's before", () => {
    expect(currentPageSchema(null)).toBe(PAGE_SCHEMA);
    expect(currentPageSchema(new Y.Doc())).toBe(PAGE_SCHEMA);
    expect(currentPageSchema(stamped(PAGE_SCHEMA + 2))).toBe(PAGE_SCHEMA + 2);
  });

  // The page was converted since the answer (a newer server loaded it): its
  // edits are not applied again, but rolled back while their elements are
  // there.
  it("rolls back, but does not apply again, edits made before the page was converted", async () => {
    const pageId = "schema-converted";
    const doc = new Y.Doc();
    const unmount = registerApplier(pageId, docApplier(doc));
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true });
    send(two);
    await end();
    const id = lastAnswer(pageId)?.id as string;
    expect(lastAnswer(pageId)?.proposal?.schema).toBe(0);
    expect(migratePage(doc)).toBe(true);

    useAgent.getState().rollBack(pageId, id, "Ирина");
    expect(readNodes(doc)).toEqual([]);
    expect(lastAnswer(pageId)?.decision).toBe("rolledback");
    expect(reapplyBlocked(lastAnswer(pageId) as AgentMessage, pageSchema(doc))).toBe(STALE_EDITS);
    useAgent.getState().reapply(pageId, id);
    expect(readNodes(doc)).toEqual([]);
    expect(lastAnswer(pageId)).toMatchObject({
      decision: "rolledback",
      error: "Правки сделаны для прежней версии страницы.",
    });
    unmount();
  });
});

describe("rollback records", () => {
  // One answer adding a block on the page; returns the answer's id.
  async function answer(pageId: string) {
    const stream = streamed();
    useAgent
      .getState()
      .ask({ api: stream.api, projectId: "p", pageId, text: "?", selection: [], canEdit: true });
    stream.send(
      '<edits>[{"op":"add","key":"a","type":"rect","x":0,"y":0,"width":64,"height":64}]</edits>',
    );
    await stream.end();
    return lastAnswer(pageId)?.id as string;
  }

  it("are dropped with the conversation", async () => {
    const pageId = "records-reset";
    const unmount = registerApplier(pageId, docApplier(new Y.Doc()));
    const id = await answer(pageId);
    expect(canRollBack(id)).toBe(true);
    useAgent.getState().reset(pageId);
    expect(canRollBack(id)).toBe(false);
    unmount();
  });

  it("are dropped when another conversation is opened", async () => {
    const pageId = "records-open";
    const unmount = registerApplier(pageId, docApplier(new Y.Doc()));
    const api = {
      get: async () => ({ content: [{ id: "old", role: "user", text: "Раньше" }] }),
    } as unknown as ApiClient;
    const id = await answer(pageId);
    expect(await useAgent.getState().open({ api, projectId: "p", pageId, id: "c2" })).toBe(true);
    expect(canRollBack(id)).toBe(false);
    unmount();
  });

  it("are kept for the latest answers only", async () => {
    const pageId = "records-cap";
    const unmount = registerApplier(pageId, docApplier(new Y.Doc()));
    const ids: string[] = [];
    for (let i = 0; i < 21; i++) ids.push(await answer(pageId));
    expect(ids.map(canRollBack)).toEqual([false, ...Array(20).fill(true)]);
    unmount();
  });
});

describe("edits while the page is not on the canvas", () => {
  // The server's copy of each page, opened in the background (or refused).
  function server(refuse?: string) {
    const docs = new Map<string, Y.Doc>();
    const log: string[] = [];
    setPageOpener(async (pageId) => {
      log.push("open");
      if (refuse) throw new Error(refuse);
      const doc = docs.get(pageId) ?? new Y.Doc();
      docs.set(pageId, doc);
      return {
        doc,
        flush: async () => {
          log.push("flush");
        },
        close: () => log.push("close"),
      };
    });
    return { docs, log };
  }

  it("writes the blocks that closed meanwhile, in order, once the canvas is back", async () => {
    const pageId = "audit-page";
    server();
    const writes: AgentEdit[] = [];
    const applier = docApplier(new Y.Doc(), writes);
    const unmount = registerApplier(pageId, applier);
    const { api, send, end } = streamed();
    useAgent.getState().ask({
      api,
      projectId: "audit-project",
      pageId,
      text: "make two blocks",
      selection: [],
      canEdit: true,
      background,
    });
    unmount();
    send(block("a"));
    const unmountAgain = registerApplier(pageId, applier);
    send(block("b"));
    await end();
    unmountAgain();
    expect(writes.map((edit) => edit.op === "add" && edit.key)).toEqual(["a", "b"]);
    expect(lastAnswer(pageId)?.proposal?.edits).toHaveLength(2);
  });

  it("writes them into the page opened in the background, and rolls them back there", async () => {
    const pageId = "background-page";
    const { docs, log } = server();
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true, background });
    send(block("a"));
    send(block("b"));
    await end();
    expect(texts(docs.get(pageId))).toEqual(["a", "b"]);
    expect(log).toEqual(["open", "flush", "close"]);
    const answer = lastAnswer(pageId);
    expect(answer).toMatchObject({ decision: "applied", streaming: false });
    useAgent.getState().rollBack(pageId, answer?.id as string, "Ирина");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(texts(docs.get(pageId))).toEqual([]);
    expect(lastAnswer(pageId)?.decision).toBe("rolledback");
    expect(log.slice(3)).toEqual(["open", "flush", "close"]);
  });

  it("saves what went into the background before the canvas takes over", async () => {
    const pageId = "back-again-page";
    const { docs, log } = server();
    const canvas = new Y.Doc();
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true, background });
    send(block("a"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const unmount = registerApplier(pageId, {
      ...docApplier(canvas),
      write: (edits, ids, first) => {
        log.push("canvas");
        return writeEdits(canvas, edits, ids, {}, first);
      },
    });
    send(block("b"));
    await end();
    unmount();
    expect(texts(docs.get(pageId))).toEqual(["a"]);
    // What went into the background is in the canvas' copy at once.
    expect(texts(canvas)).toEqual(["a", "b"]);
    expect(log).toEqual(["open", "flush", "canvas", "flush", "close"]);
  });

  it("brings what went into the background into the canvas before an edit there builds on it", async () => {
    const pageId = "handoff-page";
    const back = new Y.Doc();
    const canvas = new Y.Doc();
    setPageOpener(async () => ({ doc: back, flush: async () => {}, close() {} }));
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true, background });
    send(block("a"));
    await settle();
    // The canvas comes back before the server has passed the block on to it.
    const undo = new Y.UndoManager(canvas.getMap(NODES));
    const unmount = registerApplier(pageId, docApplier(canvas));
    send('<edits>[{"op":"set","id":"a","text":"Updated"}]</edits>\n');
    send(
      '<edits>[{"op":"add","key":"b","type":"rect","x":160,"y":0,"width":64,"height":64,"text":"b"},' +
        '{"op":"connect","from":"a","to":"b"}]</edits>\n',
    );
    await end();
    // Its broadcast comes later, and changes nothing.
    Y.applyUpdate(canvas, Y.encodeStateAsUpdate(back));
    unmount();
    // Every edit applied once, in the answer's order.
    expect(texts(canvas)).toEqual(["Updated", "b", ""]);
    const answer = lastAnswer(pageId);
    expect(answer?.proposal?.edits.map((edit) => edit.op)).toEqual([
      "add",
      "set",
      "add",
      "connect",
    ]);
    expect(answer?.proposal?.skipped).toBe(0);
    expect(answer).toMatchObject({ decision: "applied", streaming: false });
    expect(answer?.error).toBeUndefined();
    // The block from the background is no undo step on the canvas.
    while (undo.canUndo()) undo.undo();
    expect(texts(canvas)).toEqual(["a"]);
  });

  it("keeps the blocks to apply again when the background cannot save them before the canvas takes over", async () => {
    const pageId = "handoff-unsaved-page";
    const back = new Y.Doc();
    setPageOpener(async () => ({
      doc: back,
      flush: async () => {
        throw new Error("Страница не сохранилась");
      },
      close() {},
    }));
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true, background });
    send(block("a"));
    await settle();
    const canvas = new Y.Doc();
    const unmount = registerApplier(pageId, docApplier(canvas));
    send('<edits>[{"op":"set","id":"a","text":"Updated"}]</edits>\n');
    await end();
    // Neither the lost block nor the one building on it is written or counted.
    expect(texts(canvas)).toEqual([]);
    const answer = lastAnswer(pageId);
    expect(answer).toMatchObject({
      decision: "dropped",
      error: "Правки не применены: страница не сохранилась.",
    });
    expect(answer?.proposal).toMatchObject({ skipped: 0 });
    expect(answer?.proposal?.edits).toHaveLength(2);
    expect(canRollBack(answer?.id as string)).toBe(false);
    // «Применить снова» writes them, in order.
    useAgent.getState().reapply(pageId, answer?.id as string);
    unmount();
    expect(texts(canvas)).toEqual(["Updated"]);
    expect(lastAnswer(pageId)).toMatchObject({ decision: "applied" });
  });

  it("counts the blocks the background could not save at the end as not written", async () => {
    const pageId = "end-unsaved-page";
    setPageOpener(async () => ({
      doc: new Y.Doc(),
      flush: async () => {
        // As open-page says it when the server refuses the change.
        throw new Error("Страница не сохранилась: страница достигла предела в 32 МБ.");
      },
      close() {},
    }));
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true, background });
    send(block("a"));
    await end();
    const answer = lastAnswer(pageId);
    expect(answer).toMatchObject({
      decision: "dropped",
      error: "Правки не применены: страница не сохранилась: страница достигла предела в 32 МБ.",
    });
    expect(answer?.proposal?.edits).toHaveLength(1);
    expect(canRollBack(answer?.id as string)).toBe(false);
  });

  it("keeps the edits to apply again when the page cannot be opened", async () => {
    const pageId = "refused-page";
    server("Нет доступа к странице");
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: true, background });
    send(block("a"));
    await end();
    const answer = lastAnswer(pageId);
    expect(answer).toMatchObject({
      decision: "dropped",
      error: "Правки не применены: нет доступа к странице.",
    });
    expect(answer?.proposal?.edits).toHaveLength(1);
    // Never written: made for the page as this tab has pages; the canvas'
    // page has the schema the server gives every page it loads.
    expect(answer?.proposal?.schema).toBe(PAGE_SCHEMA);
    const canvas = new Y.Doc();
    canvas.getMap(META).set(SCHEMA_KEY, PAGE_SCHEMA);
    const unmount = registerApplier(pageId, docApplier(canvas));
    useAgent.getState().reapply(pageId, answer?.id as string);
    unmount();
    expect(texts(canvas)).toEqual(["a"]);
    expect(lastAnswer(pageId)).toMatchObject({ decision: "applied" });
    expect(lastAnswer(pageId)?.error).toBeUndefined();
  });

  it("never writes a viewer's edits", async () => {
    const pageId = "viewer-page";
    const { log } = server();
    const { api, send, end } = streamed();
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text: "?", selection: [], canEdit: false, background });
    send(block("a"));
    await end();
    expect(log).toEqual([]);
    expect(lastAnswer(pageId)).toMatchObject({
      decision: "dropped",
      error: "Правки не применены: у вас только просмотр.",
    });
  });
});

describe("a new conversation while the agent works", () => {
  const ask = (api: ApiClient, pageId: string, text = "?") =>
    useAgent
      .getState()
      .ask({ api, projectId: "p", pageId, text, selection: [], canEdit: true, background });

  it("stops the answer, keeps what it wrote and saves it stopped before the window clears", async () => {
    const pageId = "reset-working-page";
    const canvas = new Y.Doc();
    const unmount = registerApplier(pageId, docApplier(canvas));
    const { api, send, end, saves } = streamed();
    ask(api, pageId);
    send(block("a"));
    useAgent.getState().reset(pageId);
    expect(useAgent.getState().conversations[pageId]).toBeUndefined();
    // The request is gone: the rest of the answer never comes in.
    send(block("b"));
    await end();
    unmount();
    expect(texts(canvas)).toEqual(["a"]);
    expect(saves).toHaveLength(1);
    expect(saves[0]?.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(saves[0]?.[1]).toMatchObject({
      decision: "applied",
      error: "Остановлено: начат новый диалог.",
      proposal: { edits: [{ op: "add", key: "a" }] },
    });
  });

  it("writes nothing it had not written yet, also into a page still being opened", async () => {
    const pageId = "reset-pending-page";
    const doc = new Y.Doc();
    let opened: (page: OpenPage) => void = () => {};
    setPageOpener(
      () =>
        new Promise((resolve) => {
          opened = resolve;
        }),
    );
    const { api, send, end, saves } = streamed();
    ask(api, pageId);
    send(block("orphan"));
    useAgent.getState().reset(pageId);
    let closed = false;
    opened({ doc, flush: async () => {}, close: () => (closed = true) });
    await end();
    expect(readNodes(doc)).toHaveLength(0);
    expect(closed).toBe(true);
    expect(saves.at(-1)?.at(-1)).toMatchObject({
      error: "Остановлено: начат новый диалог. Не применено правок: 1.",
    });
    expect(saves.at(-1)?.at(-1)).not.toHaveProperty("proposal");
  });

  it("stops and saves the answer a follow-up question stopped too", async () => {
    const pageId = "reset-two-page";
    const doc = new Y.Doc();
    const opening: ((page: OpenPage) => void)[] = [];
    setPageOpener(() => new Promise((resolve) => opening.push(resolve)));
    const { api, send, end, saves } = streamed();
    ask(api, pageId);
    send(block("a"));
    // A follow-up stops the first answer; its block still waits for the page.
    ask(api, pageId);
    send(block("b"));
    useAgent.getState().reset(pageId);
    for (const open of opening) open({ doc, flush: async () => {}, close() {} });
    await end();
    expect(readNodes(doc)).toHaveLength(0);
    const stopped = "Остановлено: начат новый диалог. Не применено правок: 1.";
    expect(saves.at(-1)?.map((message) => message.error ?? message.role)).toEqual([
      "user",
      stopped,
      "user",
      stopped,
    ]);
  });

  it("saves what went into the background, and says so when it could not", async () => {
    const pageId = "reset-background-page";
    const doc = new Y.Doc();
    let refuse: (error: Error) => void = () => {};
    setPageOpener(async () => ({
      doc,
      flush: () =>
        new Promise<void>((_, reject) => {
          refuse = reject;
        }),
      close() {},
    }));
    const { api, send, end, saves } = streamed();
    ask(api, pageId);
    send(block("a"));
    await settle();
    useAgent.getState().reset(pageId);
    await settle();
    // Saved stopped at once, with the block as written…
    expect(saves).toHaveLength(1);
    expect(saves[0]?.at(-1)).toMatchObject({
      decision: "applied",
      error: "Остановлено: начат новый диалог.",
    });
    // …and again once the background turns out not to have saved it.
    refuse(new Error("Страница не сохранилась"));
    await end();
    expect(saves).toHaveLength(2);
    expect(saves[1]?.at(-1)).toMatchObject({
      decision: "dropped",
      error: "Правки не применены: страница не сохранилась. Остановлено: начат новый диалог.",
    });
    expect(useAgent.getState().conversations[pageId]).toBeUndefined();
  });

  it("stops it too when another conversation is opened", async () => {
    const pageId = "open-working-page";
    const canvas = new Y.Doc();
    const unmount = registerApplier(pageId, docApplier(canvas));
    const stream = streamed();
    ask(stream.api, pageId);
    stream.send(block("a"));
    const api = {
      ...stream.api,
      get: async () => ({ content: [{ id: "old", role: "user", text: "Раньше" }], revision: 1 }),
    } as unknown as ApiClient;
    expect(await useAgent.getState().open({ api, projectId: "p", pageId, id: "other" })).toBe(true);
    stream.send(block("b"));
    await stream.end();
    unmount();
    expect(texts(canvas)).toEqual(["a"]);
    expect(stream.saves.at(-1)?.at(-1)).toMatchObject({
      error: "Остановлено: открыт другой диалог.",
    });
    expect(useAgent.getState().conversations[pageId]?.map((message) => message.text)).toEqual([
      "Раньше",
    ]);
  });

  it("keeps working when the conversation it works on is opened again", async () => {
    const pageId = "reopen-working-page";
    const canvas = new Y.Doc();
    const unmount = registerApplier(pageId, docApplier(canvas));
    const stream = streamed();
    ask(stream.api, pageId);
    stream.send(block("a"));
    const id = useAgent.getState().conversationIds[pageId] as string;
    let reads = 0;
    const api = {
      ...stream.api,
      get: async () => {
        reads++;
        return { content: [], revision: 1 };
      },
    };
    expect(
      await useAgent
        .getState()
        .open({ api: api as unknown as ApiClient, projectId: "p", pageId, id }),
    ).toBe(true);
    expect(reads).toBe(0);
    stream.send(block("b"));
    await stream.end();
    unmount();
    expect(texts(canvas)).toEqual(["a", "b"]);
    expect(lastAnswer(pageId)).toMatchObject({ decision: "applied", streaming: false });
  });

  // An answer stopped while its page is still being opened in the
  // background (`opened` lets it open); the conversation is read back as
  // saved last.
  function stoppedWhileOpening(pageId: string) {
    let opened: (page: OpenPage) => void = () => {};
    setPageOpener(
      () =>
        new Promise((resolve) => {
          opened = resolve;
        }),
    );
    const stream = streamed();
    const reads: string[] = [];
    const api = {
      ...stream.api,
      get: async (path: string) => {
        reads.push(path);
        return { content: structuredClone(stream.saves.at(-1)), revision: stream.saves.length };
      },
    } as unknown as ApiClient;
    ask(api, pageId);
    stream.send(block("orphan"));
    const id = useAgent.getState().conversationIds[pageId] as string;
    useAgent.getState().reset(pageId);
    const doc = new Y.Doc();
    let closed = false;
    return {
      ...stream,
      api,
      id,
      reads,
      doc,
      closed: () => closed,
      open: () => useAgent.getState().open({ api, projectId: "p", pageId, id }),
      // The page opens in the background, and the answer finishes.
      finish: async () => {
        opened({ doc, flush: async () => {}, close: () => (closed = true) });
        await stream.end();
      },
    };
  }
  const stopped = "Остановлено: начат новый диалог. Не применено правок: 1.";
  const shown = (pageId: string) =>
    useAgent.getState().conversations[pageId]?.map((message) => message.error ?? message.role);

  it("opens it from the history while its page still opens in the background, stopped (audit R3-N1)", async () => {
    const pageId = "reopen-stopped-page";
    const answer = stoppedWhileOpening(pageId);
    expect(await answer.open()).toBe(true);
    expect(answer.reads).toEqual([`/projects/p/agent/conversations/${answer.id}`]);
    expect(useAgent.getState().conversationIds[pageId]).toBe(answer.id);
    expect(shown(pageId)).toEqual(["user", stopped]);
    expect(lastAnswer(pageId)).toMatchObject({ restored: true });
    expect(lastAnswer(pageId)?.streaming).toBeFalsy();
    // It finishes there: the page is only closed, the answer stays stopped.
    await answer.finish();
    expect(answer.closed()).toBe(true);
    expect(readNodes(answer.doc)).toHaveLength(0);
    expect(useAgent.getState().conversationIds[pageId]).toBe(answer.id);
    expect(shown(pageId)).toEqual(["user", stopped]);
    expect(answer.saves.at(-1)?.map((message) => message.error ?? message.role)).toEqual([
      "user",
      stopped,
    ]);
  });

  it("stays stopped as it was when replaced again before it finished, and opens after", async () => {
    const pageId = "reopen-stopped-twice-page";
    const answer = stoppedWhileOpening(pageId);
    expect(await answer.open()).toBe(true);
    useAgent.getState().reset(pageId);
    expect(answer.saves.at(-1)?.map((message) => message.error ?? message.role)).toEqual([
      "user",
      stopped,
    ]);
    expect(await answer.open()).toBe(true);
    expect(shown(pageId)).toEqual(["user", stopped]);
    useAgent.getState().reset(pageId);
    await answer.finish();
    expect(useAgent.getState().conversations[pageId]).toBeUndefined();
    // Finished: opened from the history as any other.
    expect(await answer.open()).toBe(true);
    expect(answer.reads).toHaveLength(3);
    expect(useAgent.getState().conversationIds[pageId]).toBe(answer.id);
    expect(shown(pageId)).toEqual(["user", stopped]);
  });

  it("keeps what was asked in it meanwhile when the stopped answer finishes", async () => {
    const pageId = "reopen-stopped-asked-page";
    const answer = stoppedWhileOpening(pageId);
    expect(await answer.open()).toBe(true);
    ask(answer.api, pageId, "Дальше?");
    answer.send("Дальше всё.");
    await answer.end();
    expect(answer.saves.at(-1)?.map((message) => message.text)).toEqual([
      "?",
      expect.any(String),
      "Дальше?",
      "Дальше всё.",
    ]);
    await answer.finish();
    expect(shown(pageId)).toEqual(["user", stopped, "user", "assistant"]);
    expect(answer.saves.at(-1)?.map((message) => message.error ?? message.role)).toEqual([
      "user",
      stopped,
      "user",
      "assistant",
    ]);
  });

  // An answer stopped while its page, opened in the background, is being
  // saved (`refuse` fails that save); the conversation is opened from the
  // history with its read held until `release`.
  async function stoppedWhileSaving(pageId: string) {
    let refuse: (error: Error) => void = () => {};
    setPageOpener(async () => ({
      doc: new Y.Doc(),
      flush: () =>
        new Promise<void>((_, reject) => {
          refuse = reject;
        }),
      close() {},
    }));
    const stream = streamed();
    let release: () => void = () => {};
    const api = {
      ...stream.api,
      get: async () => {
        const content = structuredClone(stream.saves.at(-1));
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { content, revision: 1 };
      },
    } as unknown as ApiClient;
    ask(api, pageId);
    stream.send(block("a"));
    await settle();
    const id = useAgent.getState().conversationIds[pageId] as string;
    useAgent.getState().reset(pageId);
    const opening = useAgent.getState().open({ api, projectId: "p", pageId, id });
    await settle();
    return {
      ...stream,
      refuse: async () => {
        refuse(new Error("Страница не сохранилась"));
        await settle();
      },
      opened: async () => {
        release();
        expect(await opening).toBe(true);
      },
    };
  }
  const unsaved = "Правки не применены: страница не сохранилась. Остановлено: начат новый диалог.";

  it("shows what its page in the background could not save, when that comes while it opens", async () => {
    const pageId = "reopen-unsaved-opening-page";
    const answer = await stoppedWhileSaving(pageId);
    // Read as saved stopped, with the block applied; then the save fails.
    await answer.refuse();
    await answer.opened();
    expect(lastAnswer(pageId)).toMatchObject({
      decision: "dropped",
      error: unsaved,
      restored: true,
    });
  });

  it("shows what its page in the background could not save, when that comes once it opened", async () => {
    const pageId = "reopen-unsaved-opened-page";
    const answer = await stoppedWhileSaving(pageId);
    await answer.opened();
    expect(lastAnswer(pageId)).toMatchObject({
      decision: "applied",
      error: "Остановлено: начат новый диалог.",
    });
    await answer.refuse();
    expect(lastAnswer(pageId)).toMatchObject({
      decision: "dropped",
      error: unsaved,
      restored: true,
    });
    expect(answer.saves.at(-1)?.at(-1)).toMatchObject({ decision: "dropped", error: unsaved });
  });

  it("does not save a deleted conversation again", async () => {
    const pageId = "remove-working-page";
    const unmount = registerApplier(pageId, docApplier(new Y.Doc()));
    const stream = streamed();
    ask(stream.api, pageId);
    stream.send(block("a"));
    const id = useAgent.getState().conversationIds[pageId] as string;
    const api = { ...stream.api, delete: async () => {} } as unknown as ApiClient;
    await useAgent.getState().remove({ api, projectId: "p", pageId, id });
    await stream.end();
    unmount();
    expect(stream.saves).toEqual([]);
    expect(useAgent.getState().conversations[pageId]).toBeUndefined();
  });
});

describe("a conversation picked in the history while the user picks something else (audit R4-N1)", () => {
  // The project's history: each read is held until the test lets it come
  // (`arrive`, the conversation with one question named after it, or what is
  // given) or fails it (`fail`), once what is due ran; `reads` lists what
  // was read. Questions are answered as `streamed` does.
  function history() {
    const stream = streamed();
    const reads: string[] = [];
    const held = new Map<string, { arrive(value: unknown): void; fail(error: Error): void }>();
    const api = {
      ...stream.api,
      get: (path: string) =>
        new Promise((resolve, reject) => {
          const key = path.includes("?") ? "list" : (path.split("/").at(-1) as string);
          reads.push(key);
          held.set(key, { arrive: resolve, fail: reject });
        }),
      delete: async () => {},
    } as unknown as ApiClient;
    return {
      ...stream,
      api,
      reads,
      open: (pageId: string, id: string) =>
        useAgent.getState().open({ api, projectId: "p", pageId, id }),
      arrive: async (
        key: string,
        value: unknown = { content: [{ id: `q-${key}`, role: "user", text: key }], revision: 1 },
      ) => {
        await settle();
        held.get(key)?.arrive(value);
        for (let i = 0; i < 3; i++) await settle();
      },
      fail: async (key: string) => {
        await settle();
        held.get(key)?.fail(new ApiError(404, "not_found", "Не найдено"));
        for (let i = 0; i < 3; i++) await settle();
      },
    };
  }
  const ask = (api: ApiClient, pageId: string, text: string) =>
    useAgent.getState().ask({ api, projectId: "p", pageId, text, selection: [], canEdit: false });
  const shownTexts = (pageId: string) =>
    useAgent.getState().conversations[pageId]?.map((message) => message.text);
  // The answer at work on the page goes on and finishes there.
  async function answers(server: ReturnType<typeof history>, pageId: string) {
    expect(lastAnswer(pageId)).toMatchObject({ streaming: true });
    server.send("Новый ответ.");
    await server.end();
    expect(lastAnswer(pageId)).toMatchObject({ text: "Новый ответ.", streaming: false });
    expect(lastAnswer(pageId)?.error).toBeUndefined();
  }

  it("keeps a new conversation asked in while an older one is read", async () => {
    const pageId = "late-open-new-page";
    const server = history();
    const opening = server.open(pageId, "A");
    await settle();
    useAgent.getState().reset(pageId);
    ask(server.api, pageId, "Новый вопрос");
    const fresh = useAgent.getState().conversationIds[pageId];
    await server.arrive("A");
    expect(useAgent.getState().conversationIds[pageId]).toBe(fresh);
    expect(shownTexts(pageId)).toEqual(["Новый вопрос", ""]);
    expect(await opening).toBeNull();
    await answers(server, pageId);
  });

  it("keeps the conversation shown when asked in it while another one is read", async () => {
    const pageId = "late-open-ask-page";
    const server = history();
    const shown = server.open(pageId, "W");
    await server.arrive("W");
    expect(await shown).toBe(true);
    const opening = server.open(pageId, "A");
    await settle();
    ask(server.api, pageId, "Ещё вопрос");
    await server.arrive("A");
    expect(useAgent.getState().conversationIds[pageId]).toBe("W");
    expect(shownTexts(pageId)).toEqual(["W", "Ещё вопрос", ""]);
    expect(await opening).toBeNull();
    await answers(server, pageId);
  });

  it("keeps a new conversation asked in while this tab still saves the one being opened", async () => {
    const pageId = "late-open-saving-page";
    const server = history();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const put = (server.api as unknown as { put: (path: string, body: unknown) => unknown }).put;
    const api = {
      ...server.api,
      put: async (path: string, body: unknown) => {
        await gate;
        return put(path, body);
      },
    } as unknown as ApiClient;
    ask(api, pageId, "Старый вопрос");
    server.send("Старый ответ.");
    await server.end();
    const old = useAgent.getState().conversationIds[pageId] as string;
    useAgent.getState().reset(pageId);
    // It waits for its save, then is read.
    const opening = useAgent.getState().open({ api, projectId: "p", pageId, id: old });
    await settle();
    useAgent.getState().reset(pageId);
    ask(api, pageId, "Новый вопрос");
    const fresh = useAgent.getState().conversationIds[pageId];
    release();
    await server.arrive(old);
    expect(server.reads).toEqual([]);
    expect(useAgent.getState().conversationIds[pageId]).toBe(fresh);
    expect(shownTexts(pageId)).toEqual(["Новый вопрос", ""]);
    expect(await opening).toBeNull();
    await answers(server, pageId);
  });

  it.each([
    ["the last one", "B", "A"],
    ["the first one", "A", "B"],
  ])(
    "opens the last of two conversations picked when %s is read first",
    async (_, first, second) => {
      const pageId = `last-pick-${first}-page`;
      const server = history();
      const seen: (string | undefined)[] = [];
      const unsubscribe = useAgent.subscribe((state) => {
        if (seen.at(-1) !== state.conversationIds[pageId]) seen.push(state.conversationIds[pageId]);
      });
      const a = server.open(pageId, "A");
      const b = server.open(pageId, "B");
      await settle();
      await server.arrive(first as string);
      await server.arrive(second as string);
      unsubscribe();
      // A never shows, not even for a moment.
      expect(seen).toEqual(["B"]);
      expect(shownTexts(pageId)).toEqual(["B"]);
      expect(await b).toBe(true);
      expect(await a).toBeNull();
    },
  );

  it("says nothing and changes nothing when a read no longer wanted fails", async () => {
    const pageId = "late-open-failed-page";
    const server = history();
    const opening = server.open(pageId, "A");
    await settle();
    useAgent.getState().reset(pageId);
    ask(server.api, pageId, "Новый вопрос");
    const fresh = useAgent.getState().conversationIds[pageId];
    await server.fail("A");
    expect(useAgent.getState().conversationIds[pageId]).toBe(fresh);
    expect(shownTexts(pageId)).toEqual(["Новый вопрос", ""]);
    // Superseded, not failed: the window has nothing to tell.
    expect(await opening).toBeNull();
    await answers(server, pageId);
    // The last one picked failing is a failure, and changes nothing either.
    const gone = server.open(pageId, "B");
    await server.fail("B");
    expect(await gone).toBe(false);
    expect(useAgent.getState().conversationIds[pageId]).toBe(fresh);
    expect(shownTexts(pageId)).toEqual(["Новый вопрос", "Новый ответ."]);
  });

  it("does not open the latest conversation over one picked while it is looked up", async () => {
    const pageId = "late-restore-page";
    const server = history();
    const restoring = useAgent.getState().restore({ api: server.api, projectId: "p", pageId });
    await settle();
    const opening = server.open(pageId, "B");
    await settle();
    await server.arrive("list", [{ id: "L" }]);
    await server.arrive("B");
    await server.arrive("L");
    await restoring;
    expect(await opening).toBe(true);
    expect(server.reads).not.toContain("L");
    expect(useAgent.getState().conversationIds[pageId]).toBe("B");
    expect(shownTexts(pageId)).toEqual(["B"]);
  });

  it("does not open a conversation deleted while it is read", async () => {
    const pageId = "late-open-removed-page";
    const server = history();
    const opening = server.open(pageId, "A");
    await settle();
    await useAgent.getState().remove({ api: server.api, projectId: "p", pageId, id: "A" });
    await server.arrive("A");
    expect(useAgent.getState().conversations[pageId]).toBeUndefined();
    expect(await opening).toBeNull();
  });

  it("goes on opening a conversation when the one shown is deleted meanwhile", async () => {
    const pageId = "open-shown-removed-page";
    const server = history();
    ask(server.api, pageId, "Старый вопрос");
    server.send("Старый ответ.");
    await server.end();
    const shown = useAgent.getState().conversationIds[pageId] as string;
    const opening = server.open(pageId, "B");
    await settle();
    await useAgent.getState().remove({ api: server.api, projectId: "p", pageId, id: shown });
    expect(useAgent.getState().conversations[pageId]).toBeUndefined();
    await server.arrive("B");
    expect(await opening).toBe(true);
    expect(useAgent.getState().conversationIds[pageId]).toBe("B");
    expect(shownTexts(pageId)).toEqual(["B"]);
  });
});

describe("saving a conversation others continue", () => {
  const PID = "shared-project";
  const proposal: Proposal = { edits: [{ op: "delete", id: "n0" }], ids: {}, skipped: 0 };
  const said = (id: string, role: "user" | "assistant", text: string, more = {}) => ({
    id,
    role,
    text,
    ...more,
  });
  type Saved = { id: string; text: string; decision?: string };

  // The server: one stored conversation (`id`), saves checked against its
  // revision (stored as sent: the merging is the server's own business).
  function server(content: unknown[], revision: number, id = "c1") {
    const stored = { content, revision };
    const puts: { revision: number; messages: Saved[] }[] = [];
    let onLine: (line: unknown) => void = () => {};
    let finish: () => void = () => {};
    const api = {
      get: async (path: string) => {
        expect(path).toBe(`/projects/${PID}/agent/conversations/${id}`);
        return structuredClone(stored);
      },
      put: async (_path: string, body: { revision: number; messages: Saved[] }) => {
        puts.push(structuredClone(body));
        if (body.revision !== stored.revision) {
          throw new ApiError(409, "conversation_conflict", "conflict");
        }
        stored.content = body.messages;
        stored.revision++;
        return { revision: stored.revision };
      },
      postLines: (_path: string, _body: unknown, callback: (line: unknown) => void) => {
        onLine = callback;
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      },
    };
    const answer = async (text: string) => {
      onLine({ delta: text });
      finish();
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    };
    return { api, client: api as unknown as ApiClient, stored, puts, answer };
  }

  const before = [
    said("q0", "user", "Удали n0", { author: { id: "oleg", name: "Олег" }, at: 1 }),
    said("a0", "assistant", "Удалил.", { proposal, decision: "applied" }),
  ];
  const ask = (api: ApiClient, pageId: string, text: string) =>
    useAgent.getState().ask({ api, projectId: PID, pageId, text, selection: [], canEdit: false });

  it("saves on the revision it read, then on the one it saved", async () => {
    const pageId = "shared-page-1";
    const { client, puts, answer } = server(before, 3);
    expect(await useAgent.getState().open({ api: client, projectId: PID, pageId, id: "c1" })).toBe(
      true,
    );
    ask(client, pageId, "Что ещё?");
    await answer("Всё.");
    ask(client, pageId, "Точно?");
    await answer("Да.");
    expect(puts.map((put) => put.revision)).toEqual([3, 4]);
  });

  it("puts its own changes on top of what others saved meanwhile, and saves once more", async () => {
    const pageId = "shared-page-2";
    const { client, stored, puts, answer } = server(before, 3);
    await useAgent.getState().open({ api: client, projectId: PID, pageId, id: "c1" });
    // Meanwhile another member rolled the edits back and asked something.
    stored.content = [
      before[0],
      { ...before[1], decision: "rolledback", rolledBack: [0], rollback: { by: "Вера", at: "x" } },
      said("q1", "user", "А так?", { author: { id: "vera", name: "Вера" }, at: 2 }),
      said("a1", "assistant", "Так тоже.", { author: { id: "vera", name: "Вера" } }),
    ];
    stored.revision = 4;
    ask(client, pageId, "Что ещё?");
    await answer("Всё.");
    expect(puts.map((put) => put.revision)).toEqual([3, 4]);
    const retried = puts[1]?.messages ?? [];
    // Theirs as they saved them (not this tab's stale copies), then this tab's.
    expect(retried.map((message) => message.text)).toEqual([
      "Удали n0",
      "Удалил.",
      "А так?",
      "Так тоже.",
      "Что ещё?",
      "Всё.",
    ]);
    expect(retried[1]?.decision).toBe("rolledback");
    // The tab shows the conversation as saved, and the next save builds on it.
    const shown = useAgent.getState().conversations[pageId] ?? [];
    expect(shown.map((message) => message.text)).toEqual(retried.map((message) => message.text));
    expect(shown[1]?.decision).toBe("rolledback");
    ask(client, pageId, "Ещё?");
    await answer("Нет.");
    expect(puts.map((put) => put.revision)).toEqual([3, 4, 5]);
  });

  it("gives up quietly when the retry conflicts too", async () => {
    const pageId = "shared-page-3";
    const { api, client, stored, puts, answer } = server(before, 3);
    await useAgent.getState().open({ api: client, projectId: PID, pageId, id: "c1" });
    // Someone saves before each of this tab's saves.
    const put = api.put;
    api.put = async (path, body) => {
      stored.revision++;
      return put(path, body);
    };
    ask(client, pageId, "?");
    await answer("!");
    expect(puts).toHaveLength(2);
    expect(useAgent.getState().conversations[pageId]?.at(-1)).toMatchObject({
      text: "!",
      streaming: false,
    });
    expect(useAgent.getState().conversations[pageId]?.at(-1)?.error).toBeUndefined();
  });

  it("keeps only the page's conversation, and those being saved, to put its changes on top", async () => {
    const pageId = "shared-page-4";
    const long = "x".repeat(10_000);
    const content = Array.from({ length: 10 }, (_, i) =>
      said(`m${i}`, i % 2 ? "assistant" : "user", long),
    );
    const reader = { get: async () => ({ content, revision: 1 }) } as unknown as ApiClient;
    const old = Array.from({ length: 25 }, (_, i) => `old-${i}`);
    for (const id of old) {
      await useAgent.getState().open({ api: reader, projectId: PID, pageId, id });
      expect(keepsConversation(id)).toBe(true);
    }
    useAgent.getState().reset(pageId);
    expect(old.filter(keepsConversation)).toEqual([]);

    // A save still on the way when the window starts a new conversation is
    // put on top of what others saved meanwhile, as it would be otherwise.
    const { api, client, stored, puts, answer } = server(before, 3, "c4");
    await useAgent.getState().open({ api: client, projectId: PID, pageId, id: "c4" });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const put = api.put;
    api.put = async (path, body) => {
      await gate;
      return put(path, body);
    };
    ask(client, pageId, "Что ещё?");
    await answer("Всё.");
    stored.content = [before[0], { ...before[1], decision: "rolledback", rolledBack: [0] }];
    stored.revision = 4;
    useAgent.getState().reset(pageId);
    expect(keepsConversation("c4")).toBe(true);
    release();
    for (let i = 0; i < 5; i++) await settle();
    expect(puts.map((saved) => saved.revision)).toEqual([3, 4]);
    expect(puts[1]?.messages.map((message) => message.decision)).toEqual([
      undefined,
      "rolledback",
      undefined,
      undefined,
    ]);
    expect(keepsConversation("c4")).toBe(false);
  });
});
