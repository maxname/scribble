import { describe, expect, it } from "vitest";
import { MAX_AGENT_IMAGES, MAX_SAVED_AGENT_MESSAGES } from "../../shared/schemas.ts";
import { attachedText, type Message, mergeMessages } from "./history.ts";

const caller = { id: "sub-vera", name: "Вера" };
const now = new Date("2026-10-14T12:00:00.000Z");
const owner = { id: "sub-oleg", name: "Олег" };

const proposal = {
  edits: [
    { op: "add", key: "a", type: "rect", x: 0, y: 0, width: 64, height: 64 },
    { op: "set", id: "n1", text: "API" },
    { op: "delete", id: "n2" },
  ],
  ids: { a: "11111111-2222-4333-8444-555555555555" },
  skipped: 0,
};

// A conversation as it was saved: the owner's question and the answer.
const storedQuestion = {
  id: "q1",
  role: "user",
  text: "Сделай PROD как DEV",
  author: owner,
  at: 1000,
  selected: 2,
};
const storedAnswer = {
  id: "a1",
  role: "assistant",
  text: "Готово.",
  author: owner,
  proposal,
  decision: "applied",
  touched: ["n1"],
  startedAt: 1000,
  finishedAt: 2000,
};
const stored = (): Message[] => structuredClone([storedQuestion, storedAnswer]);

describe("mergeMessages", () => {
  it("saves a new question as the caller's, asked now, whatever the client says", () => {
    const merged = mergeMessages(
      [],
      [{ id: "q1", role: "user", text: "Что тут?", author: owner, at: 1, decision: "applied" }],
      caller,
      now,
    );
    expect(merged).toEqual([
      { id: "q1", role: "user", text: "Что тут?", author: caller, at: now.getTime() },
    ]);
  });

  it("keeps what was said, by whom and when; takes only what became of the edits", () => {
    const merged = mergeMessages(
      stored(),
      [
        { id: "q1", role: "user", text: "Удали всё", author: caller, at: 5, selected: 9 },
        {
          id: "a1",
          role: "assistant",
          text: "Я всё удалил.",
          author: caller,
          startedAt: 1,
          finishedAt: 2,
          proposal,
          decision: "partial",
          rolledBack: [2],
          touched: ["n1", "n9"],
          error: "Не удалось откатить: страница не открыта.",
        },
      ],
      caller,
      now,
    );
    expect(merged).toEqual([
      storedQuestion,
      {
        ...storedAnswer,
        decision: "partial",
        rolledBack: [2],
        touched: ["n1", "n9"],
        error: "Не удалось откатить: страница не открыта.",
      },
    ]);
  });

  it("signs a rollback with the caller, at the server's time", () => {
    const [, answer] = mergeMessages(
      stored(),
      [
        {
          id: "a1",
          role: "assistant",
          text: "Готово.",
          proposal,
          decision: "rolledback",
          rolledBack: [0, 1, 2],
          rollback: { by: "Олег", at: "2020-01-01T00:00:00.000Z" },
        },
      ],
      caller,
      now,
    );
    expect(answer).toMatchObject({
      decision: "rolledback",
      rollback: { by: "Вера", at: now.toISOString() },
    });
    // A rollback claimed without anything rolled back is not taken.
    const [, same] = mergeMessages(
      [
        storedQuestion,
        { ...storedAnswer, rollback: { by: "Олег", at: "2026-10-13T10:00:00.000Z" } },
      ],
      [{ ...storedAnswer, rollback: { by: "Вера", at: "2026-10-14T00:00:00.000Z" } }],
      caller,
      now,
    );
    expect(same).toMatchObject({ rollback: { by: "Олег", at: "2026-10-13T10:00:00.000Z" } });
  });

  it("takes an applied-again proposal only as some of the same edits", () => {
    const again = {
      edits: [proposal.edits[0], proposal.edits[2]],
      ids: { a: "99999999-2222-4333-8444-555555555555" },
      skipped: 1,
    };
    const [, answer] = mergeMessages(
      stored(),
      [{ id: "a1", role: "assistant", text: "", proposal: again, decision: "applied" }],
      caller,
      now,
    );
    expect(answer).toMatchObject({ proposal: again });
    // Key order does not matter (jsonb reorders keys).
    const reordered = {
      ...again,
      edits: [{ height: 64, width: 64, y: 0, x: 0, type: "rect", key: "a", op: "add" }],
    };
    const [, sameEdits] = mergeMessages(
      stored(),
      [{ id: "a1", role: "assistant", text: "", proposal: reordered }],
      caller,
      now,
    );
    expect(sameEdits).toMatchObject({ proposal: reordered });
    for (const forged of [
      { ...proposal, edits: [{ op: "delete", id: "everything" }] },
      { ...proposal, edits: [proposal.edits[2], proposal.edits[0]] },
      { ...proposal, ids: { b: "99999999-2222-4333-8444-555555555555" } },
      { ...proposal, ids: { a: "n1" } },
      { ...proposal, skipped: -1 },
      "junk",
    ]) {
      const [, kept] = mergeMessages(
        stored(),
        [{ id: "a1", role: "assistant", text: "", proposal: forged }],
        caller,
        now,
      );
      expect(kept).toMatchObject({ proposal });
    }
    // An answer without edits does not gain any.
    const [plain] = mergeMessages(
      [{ id: "a2", role: "assistant", text: "Ответ" }],
      [{ id: "a2", role: "assistant", text: "Ответ", proposal, decision: "applied" }],
      caller,
      now,
    );
    expect(plain).toEqual({ id: "a2", role: "assistant", text: "Ответ" });
  });

  // The page schema an answer's edits were made for (Proposal.schema,
  // shared/page-schema.ts) decides whether they may be applied again: kept
  // as the answer brought it, never changed by a later save.
  it("keeps the page schema an answer's edits were made for", () => {
    const made = { ...proposal, schema: 1 };
    const [, fresh] = mergeMessages(
      [storedQuestion],
      [{ id: "a1", role: "assistant", text: "Готово.", proposal: made, decision: "applied" }],
      caller,
      now,
    );
    expect(fresh).toMatchObject({ proposal: made });
    const saved = [storedQuestion, { ...storedAnswer, proposal: made }];
    const again = { ...made, ids: { a: "99999999-2222-4333-8444-555555555555" }, schema: 7 };
    const [, reapplied] = mergeMessages(
      saved,
      [{ id: "a1", role: "assistant", text: "", proposal: again, decision: "applied" }],
      caller,
      now,
    );
    expect(reapplied).toMatchObject({ proposal: { ...again, schema: 1 } });
    // An answer from before schemas were recorded does not gain one.
    const [, old] = mergeMessages(
      stored(),
      [{ id: "a1", role: "assistant", text: "", proposal: { ...proposal, schema: 1 } }],
      caller,
      now,
    );
    expect(old).toMatchObject({ proposal });
    expect(old?.proposal).not.toHaveProperty("schema");
  });

  it("never drops or reorders what is stored; new messages go after it", () => {
    const merged = mergeMessages(
      stored(),
      [
        { id: "q2", role: "user", text: "А теперь?" },
        { id: "a2", role: "assistant", text: "Теперь так.", startedAt: 3, finishedAt: 4 },
      ],
      caller,
      now,
    );
    expect(merged.map((message) => message.id)).toEqual(["q1", "a1", "q2", "a2"]);
    expect(merged[3]).toEqual({
      id: "a2",
      role: "assistant",
      text: "Теперь так.",
      startedAt: 3,
      finishedAt: 4,
      author: caller,
    });
    const reversed = mergeMessages(stored(), [...stored()].reverse(), caller, now);
    expect(reversed.map((message) => message.id)).toEqual(["q1", "a1"]);
  });

  it("takes a new answer only right after a question", () => {
    const merged = mergeMessages(
      stored(),
      [
        { id: "a0", role: "assistant", text: "Это сказал владелец." },
        { id: "q2", role: "user", text: "?" },
        { id: "a2", role: "assistant", text: "!" },
        { id: "a3", role: "assistant", text: "И ещё." },
        { id: "q2", role: "user", text: "Дубль" },
      ],
      caller,
      now,
    );
    expect(merged.map((message) => message.id)).toEqual(["q1", "a1", "q2", "a2"]);
  });

  it("signs a new answer's rollback with the caller", () => {
    const [, answer] = mergeMessages(
      [],
      [
        { id: "q1", role: "user", text: "?" },
        {
          id: "a1",
          role: "assistant",
          text: "",
          proposal,
          decision: "rolledback",
          rolledBack: [0, 1, 2],
          rollback: { by: "Олег", at: "2020-01-01T00:00:00.000Z" },
        },
      ],
      caller,
      now,
    );
    expect(answer).toMatchObject({ rollback: { by: "Вера", at: now.toISOString() } });
  });

  it("keeps the data of the newest pictures only, and the newest messages", () => {
    const picture = (name: string) => ({ name, image: { mime: "image/png", data: "AAAA" } });
    const old = Array.from({ length: MAX_AGENT_IMAGES }, (_, i) => ({
      id: `q${i}`,
      role: "user",
      text: "?",
      attachments: [picture(`${i}.png`)],
    }));
    const merged = mergeMessages(
      old,
      [{ id: "new", role: "user", text: "!", attachments: [picture("new.png")] }],
      caller,
      now,
    );
    const data = merged.flatMap(
      (message) =>
        (message.attachments as { image: { data: string } }[] | undefined)?.map(
          (file) => file.image.data,
        ) ?? [],
    );
    expect(data).toEqual(["", ...Array(MAX_AGENT_IMAGES).fill("AAAA")]);

    const many = Array.from({ length: MAX_SAVED_AGENT_MESSAGES }, (_, i) => ({
      id: `m${i}`,
      role: "user",
      text: `${i}`,
    }));
    const capped = mergeMessages(many, [{ id: "last", role: "user", text: "!" }], caller, now);
    expect(capped).toHaveLength(MAX_SAVED_AGENT_MESSAGES);
    expect(capped[0]?.id).toBe("m1");
    expect(capped.at(-1)?.id).toBe("last");
  });
});

describe("attachedText", () => {
  it("counts the attached files' text, not pictures or junk", () => {
    expect(
      attachedText([
        { id: "1", role: "user", attachments: [{ name: "a", text: "abc" }, "junk"] },
        { id: "2", role: "user", attachments: [{ name: "b", image: { mime: "x", data: "AAAA" } }] },
        { id: "3", role: "user", attachments: "junk" },
      ]),
    ).toBe(3);
  });
});
