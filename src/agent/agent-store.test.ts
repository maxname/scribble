import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { ApiClient } from "@/api/client";
import { addNode, readNodes, updateNodeText } from "@/canvas/doc";
import {
  type AgentMessage,
  type Applier,
  canRollBack,
  loadedMessages,
  outcomeOf,
  outgoing,
  pendingAsk,
  registerApplier,
  savedMessages,
  setPageOpener,
  upstreamMessage,
  useAgent,
} from "./agent-store";
import { type AgentEdit, type Proposal, rollbackEdits, writeEdits } from "./edits";

// A streamed answer under the test's control: `send` hands over a piece,
// `end` finishes it.
function streamed() {
  let onLine: (line: unknown) => void = () => {};
  let finish: () => void = () => {};
  const api = {
    postLines: (_path: string, _body: unknown, callback: (line: unknown) => void) => {
      onLine = callback;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    },
    put: async () => ({}),
  } as unknown as ApiClient;
  return {
    api,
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
    write: (edits, ids, first) => {
      writes.push(...edits);
      return writeEdits(doc, edits, ids, {}, first);
    },
    rollback: (records) => rollbackEdits(doc, records),
    show() {},
  };
}

const lastAnswer = (pageId: string) => useAgent.getState().conversations[pageId]?.at(-1);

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

describe("outcomeOf", () => {
  const edits = (n: number) => ({
    edits: Array.from({ length: n }, (_, i) => ({ op: "delete" as const, id: `n${i}` })),
    ids: {},
    skipped: 0,
  });
  it("tells edits, a plain answer and a rollback apart", () => {
    expect(outcomeOf([{ id: "1", role: "assistant", text: "Ответ" }])).toEqual({
      outcome: "answer",
      edits: 0,
    });
    expect(
      outcomeOf([
        { id: "1", role: "assistant", text: "", proposal: edits(6), decision: "applied" },
        {
          id: "2",
          role: "assistant",
          text: "",
          proposal: edits(3),
          decision: "partial",
          rolledBack: [0],
        },
      ]),
    ).toEqual({ outcome: "edits", edits: 8 });
    expect(
      outcomeOf([
        { id: "1", role: "assistant", text: "", proposal: edits(2), decision: "rolledback" },
      ]),
    ).toEqual({ outcome: "rolledback", edits: 0 });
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
  const background = { token: () => "token", style: () => ({}) };
  const block = (key: string) =>
    `<edits>[{"op":"add","key":"${key}","type":"rect","x":0,"y":0,"width":64,"height":64,"text":"${key}"}]</edits>\n`;
  const texts = (doc: Y.Doc | undefined) => (doc ? readNodes(doc).map((node) => node.text) : []);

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
    expect(texts(canvas)).toEqual(["b"]);
    expect(log).toEqual(["open", "flush", "canvas", "flush", "close"]);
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
    const canvas = new Y.Doc();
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
