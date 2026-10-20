import { PAGE_SCHEMA, pageSchema } from "@shared/page-schema";
import {
  type AgentAttachment,
  isImageAttachment,
  MAX_AGENT_ATTACHED,
  MAX_AGENT_ATTACHMENTS,
  MAX_AGENT_IMAGES,
  MAX_SAVED_AGENT_MESSAGES,
} from "@shared/schemas";
import * as Y from "yjs";
import { create } from "zustand";
import { type ApiClient, ApiError } from "@/api/client";
import type { NodeStyle } from "@/canvas/style";
import { type OpenPage, openPageDoc } from "@/collab/open-page";
import type {
  AgentEdit,
  EditRecord,
  Proposal,
  RollbackResult,
  RollbackSummary,
  WriteResult,
} from "./edits";
import { restoreProposal, rollbackEdits, withDependentEdits, writeEdits } from "./edits";
import { parseWork } from "./work";

// The conversation with the agent on each page. The answer streams into the
// last message; each block of edits in it is written into the page as soon
// as it closes (through the page's applier, registered by the canvas, or —
// when the user has left the page — into the page opened in the background)
// and can be rolled back item by item. Each finished answer and each
// rollback is saved (`/agent/conversations/:id`); the latest conversation
// opens again after a reload, older ones from «История диалогов».

export interface AgentMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  // How many elements were selected when the question was asked.
  selected?: number;
  // Files attached to a question, as text.
  attachments?: AgentAttachment[];
  // Who asked, and when (ms).
  author?: { id: string; name: string };
  at?: number;
  // The answer is still coming.
  streaming?: boolean;
  // Why the answer stopped short (Russian, for the user).
  error?: string;
  // The edits the answer applied (all its blocks), and what became of them.
  proposal?: Proposal;
  decision?: Decision;
  // Edits (by index) rolled back since.
  rolledBack?: number[];
  // Who rolled the answer's edits back, and when.
  rollback?: { by: string; at: string };
  // What the last rollback could not undo (this tab only).
  lastRollback?: RollbackSummary;
  // What the edits added or changed (to show them on the canvas).
  touched?: string[];
  // When the answer began and ended (ms), for «Готово · 6 правок · 14 с».
  startedAt?: number;
  finishedAt?: number;
  // Opened from history (its edits are no longer in this tab's undo).
  restored?: boolean;
}

// "applied": the edits are on the page; "partial" / "rolledback": some or all
// were rolled back. Older conversations also have "pending", "rejected" and
// "dropped" (proposals that waited for «Применить»).
export type Decision = "pending" | "applied" | "partial" | "rolledback" | "rejected" | "dropped";

// Writes an answer's edits into the open page: the canvas registers one per
// page for editors (null from it: not now, e.g. while it is read-only).
export interface Applier {
  // The page's document on the canvas (what the agent wrote into the page
  // in the background is brought into it before the canvas takes over).
  doc: Y.Doc;
  write(
    edits: readonly AgentEdit[],
    ids: Record<string, string>,
    first: number,
    newStep: boolean,
  ): WriteResult | null;
  rollback(records: readonly EditRecord[]): RollbackResult | null;
  show(ids: readonly string[]): void;
}

const appliers = new Map<string, Applier>();
// Answers with edits waiting for their page, woken when its canvas comes.
const waiting = new Map<string, Set<() => void>>();
export function registerApplier(pageId: string, applier: Applier): () => void {
  appliers.set(pageId, applier);
  for (const wake of waiting.get(pageId) ?? []) wake();
  return () => {
    if (appliers.get(pageId) === applier) appliers.delete(pageId);
  };
}

// How an editor's answer reaches its page when the page is not on the canvas
// (left while the agent works): its document opened in the background with
// `token`, new blocks styled with `style` as the canvas would. No undo step
// and no outlines there; the canvas gets the edits through the server.
export interface Background {
  token(): string;
  style(): Partial<NodeStyle>;
}

// Opens a page's document away from the canvas (tests put their own).
type PageOpener = (pageId: string, token: () => string) => Promise<OpenPage>;
let openPage: PageOpener = openPageDoc;
export function setPageOpener(open: PageOpener): void {
  openPage = open;
}

// The origin of what catchUp brings into the canvas: not a local change, so
// not an undo step there (Y.UndoManager tracks origin null only).
const FROM_BACKGROUND = "agent-background";

// Brings what the page opened in the background has (saved, so the server
// has it too) into the canvas' copy at once, instead of waiting for the
// server to pass it on over the canvas' own connection: the next block may
// build on it (rename a block added there). The server's copy of it, when it
// comes, changes nothing; the canvas' provider sends it on, and the server
// has it already.
function catchUp(canvas: Y.Doc, page: Y.Doc): void {
  Y.applyUpdate(canvas, Y.encodeStateAsUpdate(page, Y.encodeStateVector(canvas)), FROM_BACKGROUND);
}

const backgroundApplier = (page: OpenPage, background: Background): Applier => ({
  doc: page.doc,
  write: (edits, ids, first) => writeEdits(page.doc, edits, ids, background.style(), first),
  rollback: (records) => rollbackEdits(page.doc, records),
  show() {},
});

// Each page's way there for the editor who asked on it in this tab.
const backgrounds = new Map<string, Background>();

// «Правки не применены: нет доступа к странице.» on the answer.
const NOT_APPLIED = "Правки не применены";
const notApplied = (reason: string) => `${NOT_APPLIED}: ${reason}.`;

// An answer's edits refer to elements and fields as the page had them at
// the schema they were made for (Proposal.schema; none recorded: 0). On a
// page converted since (shared/page-schema.ts), they may mean something
// else: «Применить снова» is not offered there. Rolling them back goes on
// while their elements are there (conflicts say what is left).
export const STALE_EDITS = "Правки сделаны для прежней версии страницы";
export function reapplyBlocked(
  message: Pick<AgentMessage, "proposal">,
  schema: number,
): string | null {
  return (message.proposal?.schema ?? 0) === schema ? null : STALE_EDITS;
}

// The schema of the page open on the canvas: its own once synced (every
// page the server loads has one), else this tab's.
export function currentPageSchema(doc: Y.Doc | null): number {
  const schema = doc ? pageSchema(doc) : 0;
  return schema > 0 ? schema : PAGE_SCHEMA;
}
const withoutNotApplied = (error: string | undefined) =>
  error?.startsWith(NOT_APPLIED) ? error.slice(error.indexOf(".") + 1).trim() || undefined : error;
// Why a page could not be opened or saved (open-page says it in Russian).
const reasonOf = (error: unknown) => {
  const message = (
    error instanceof Error && error.message ? error.message : "Страница недоступна"
  ).replace(/\.$/, "");
  return message.charAt(0).toLowerCase() + message.slice(1);
};

// Runs `use` on the page: through its canvas, else opened in the background
// (then saved and closed); `failed` hears why it could not.
function onPage(
  pageId: string,
  use: (applier: Applier) => void,
  failed: (reason: string) => void,
): void {
  const canvas = appliers.get(pageId);
  if (canvas) {
    use(canvas);
    return;
  }
  const background = backgrounds.get(pageId);
  if (!background) {
    failed("страница не открыта");
    return;
  }
  void openPage(pageId, background.token).then(
    async (page) => {
      try {
        use(backgroundApplier(page, background));
        await page.flush();
      } catch (error) {
        failed(reasonOf(error));
      } finally {
        page.close();
      }
    },
    (error: unknown) => failed(reasonOf(error)),
  );
}

// An answer's edits blocks, written in the order they close: through the
// canvas while the page is on it, else into the page opened in the
// background (editors only). `write` tells which of the answer's edits a
// block wrote (null: the applier cannot now). Before the canvas takes over
// from the background, what went there is saved, then brought into the
// canvas' copy (catchUp): a later block may build on it. A save that fails
// takes back what went into the background since the last one (`lost`: it
// is not on the page after all), and once a block could not be written the
// answer's later blocks are not written either (`missed`, with why): they
// may build on it, and «Применить снова» writes them all again in order.
// `idle` comes once the answer has ended and every block is done.
function editsQueue({
  pageId,
  canEdit,
  background,
  write,
  missed,
  lost,
  idle,
}: {
  pageId: string;
  canEdit: boolean;
  background: Background | undefined;
  write(applier: Applier, block: AgentEdit[], newStep: boolean): number[] | null;
  missed(block: AgentEdit[], reason: string): void;
  lost(indices: number[], reason: string): void;
  idle(): void;
}) {
  const blocks: AgentEdit[][] = [];
  let page: OpenPage | null = null;
  let opening = false;
  // Why the rest of the answer is not written.
  let failed: string | null = null;
  // The edits written into the background since it was last saved; being saved.
  let unsaved: number[] = [];
  let saving = false;
  // The applier of the last block (a new one starts an undo step).
  let last: Applier | null = null;
  let ended = false;
  let done = false;
  // Saves what went into the background, then goes on (`then`).
  const save = (opened: OpenPage, then: () => void) => {
    const written = unsaved;
    unsaved = [];
    saving = true;
    void opened
      .flush()
      .catch((error: unknown) => {
        if (written.length === 0) return;
        failed ??= reasonOf(error);
        lost(written, reasonOf(error));
      })
      .finally(() => {
        saving = false;
        then();
      });
  };
  const pump = () => {
    while (blocks.length > 0) {
      const block = blocks[0] as AgentEdit[];
      const canvas = appliers.get(pageId);
      if (canvas && !failed) {
        if (saving) return;
        if (page && unsaved.length > 0) {
          save(page, pump);
          return;
        }
        if (page) catchUp(canvas.doc, page.doc);
        if (write(canvas, block, canvas !== last)) {
          last = canvas;
          blocks.shift();
          continue;
        }
      }
      failed ??= !canEdit ? "у вас только просмотр" : !background ? "страница не открыта" : null;
      if (failed || !background) {
        missed(block, failed ?? "страница не открыта");
        blocks.shift();
        continue;
      }
      if (!page) {
        if (!opening) {
          opening = true;
          void openPage(pageId, background.token)
            .then(
              (opened) => {
                page = opened;
              },
              (error: unknown) => {
                failed = reasonOf(error);
              },
            )
            .finally(() => {
              opening = false;
              pump();
            });
        }
        return;
      }
      unsaved.push(...(write(backgroundApplier(page, background), block, false) ?? []));
      last = null;
      blocks.shift();
    }
    if (!ended || opening || saving || done) return;
    done = true;
    waiting.get(pageId)?.delete(pump);
    const opened = page;
    page = null;
    if (!opened) {
      idle();
      return;
    }
    // The canvas shows it at once too (a rollback right away finds it there).
    save(opened, () => {
      const canvas = appliers.get(pageId);
      if (canvas && !failed) catchUp(canvas.doc, opened.doc);
      opened.close();
      idle();
    });
  };
  waiting.set(pageId, (waiting.get(pageId) ?? new Set()).add(pump));
  return {
    push(block: AgentEdit[]) {
      if (ended) return;
      blocks.push(block);
      pump();
    },
    end() {
      ended = true;
      pump();
    },
    // Ends the answer here: the blocks not written yet are dropped (also
    // those waiting for the page to open in the background, which is then
    // only closed); what went into the background is still saved. Returns
    // how many edits were dropped.
    cancel(): number {
      const dropped = blocks.splice(0).reduce((count, block) => count + block.length, 0);
      ended = true;
      pump();
      return dropped;
    },
  };
}

// How to undo each applied edit, by message: this tab only (after a reload
// an answer's edits can be applied again, not rolled back), for the latest
// answers only, dropped with their conversation.
const MAX_UNDOABLE_ANSWERS = 20;
const undoRecords = new Map<string, EditRecord[]>();
export const canRollBack = (messageId: string) => (undoRecords.get(messageId)?.length ?? 0) > 0;
function keepRecords(messageId: string, records: EditRecord[]) {
  undoRecords.delete(messageId);
  undoRecords.set(messageId, records);
  for (const oldest of undoRecords.keys()) {
    if (undoRecords.size <= MAX_UNDOABLE_ANSWERS) break;
    undoRecords.delete(oldest);
  }
}
function forgetRecords(messages: readonly AgentMessage[] | undefined) {
  for (const message of messages ?? []) undoRecords.delete(message.id);
}

interface Where {
  api: ApiClient;
  projectId: string;
  pageId: string;
}

interface AgentState {
  conversations: Record<string, AgentMessage[]>;
  // The saved conversation each page's messages belong to.
  conversationIds: Record<string, string>;
  ask(
    input: Where & {
      // Who asks (the history is the project's).
      author?: { id: string; name: string };
      text: string;
      selection: readonly string[];
      attachments?: AgentAttachment[];
      // Editors' answers write their edits (viewers' are kept, not
      // written), into the page in the background when it is not on the
      // canvas.
      canEdit: boolean;
      background?: Background;
    },
  ): void;
  stop(pageId: string): void;
  reset(pageId: string): void;
  // Rolls back an answer's edits (some, by index, or all left), as `by`.
  rollBack(pageId: string, messageId: string, by: string, indices?: readonly number[]): void;
  // Writes an answer's edits into the page again (after a rollback or reload).
  reapply(pageId: string, messageId: string): void;
  show(pageId: string, messageId: string): void;
  // Opens a saved conversation (false: it is gone or could not be read;
  // null: something else was chosen on the page meanwhile, so it was not).
  open(where: Where & { id: string }): Promise<boolean | null>;
  // Once per page and tab: the latest saved conversation, when nothing is open.
  restore(where: Where): Promise<void>;
  remove(where: Where & { id: string }): Promise<void>;
}

// A conversation in the project's history (GET /agent/conversations).
export interface SavedConversation {
  id: string;
  title: string;
  author: { id: string; name: string };
  pageId: string;
  pageName: string;
  messages: number;
  outcome: "answer" | "edits" | "rolledback";
  edits: number;
  updatedAt: string;
}

// The agent's question waiting for an answer: the last message asks one.
export function pendingAsk(messages: readonly AgentMessage[] | undefined) {
  const last = messages?.at(-1);
  if (last?.role !== "assistant" || last.streaming) return null;
  const { ask } = parseWork(last.text);
  return ask ? { message: last, ask } : null;
}

// What the agent is doing on a page, for «Кто онлайн» (null: nothing).
export function activityOf(messages: readonly AgentMessage[] | undefined): string | null {
  const last = messages?.at(-1);
  if (last?.role === "assistant" && last.streaming) {
    return last.text.includes("<edits") || last.text.includes("<plan")
      ? "правит схему"
      : "отвечает";
  }
  return pendingAsk(messages) ? "ждёт ответа" : null;
}

const DECISION_NOTES: Partial<Record<Decision, string>> = {
  applied: "(Эти правки применены.)",
  partial: "(Часть этих правок пользователь откатил.)",
  rolledback: "(Пользователь откатил эти правки.)",
  rejected: "(Пользователь отклонил эти правки.)",
  dropped: "(Правки не применялись.)",
};

const MAX_SENT = 40;
const controllers = new Map<string, AbortController>();
const nextId = () => crypto.randomUUID();

// The answers at work on each page (streaming, or still writing their edits).
// A conversation is replaced while one works — a new one started, another
// opened from history, this one deleted — only after the answer is stopped
// (`abandon`): its stream is cut, its blocks not written yet are dropped
// (also those waiting for the page to open in the background), what it
// wrote stays on the page and in its record, and it is saved as stopped,
// saying why (`why`; null: not saved, the conversation was deleted). So
// nothing lands on the page after the window cleared, and what did is in
// «История диалогов». Opened from there while the stopped answer still
// finishes (its page still opening or saving in the background), the
// conversation takes it back (`resume`): what it still changes goes there.
interface Working {
  conversation: string;
  // The conversation as it was replaced while the answer worked on it
  // (null: it is the page's).
  away(): Away | null;
  abandon(why: string | null, away: Away): void;
  resume(): void;
}
// The conversation as it was when it was replaced: its stopped answers are
// finished and saved from here (`keep`: false once it was deleted).
interface Away {
  messages: AgentMessage[];
  keep: boolean;
}
const working = new Map<string, Set<Working>>();
const NEW_CONVERSATION = "Остановлено: начат новый диалог.";
const OTHER_CONVERSATION = "Остановлено: открыт другой диалог.";
// Where each page's conversation is saved to, and the pages restored already.
const places = new Map<string, Where>();
const restored = new Set<string>();

// What the user last asked each page's window for: every choice — a
// conversation opened, a new one started, a question asked, the one asked
// for deleted — takes the next turn, with the conversation it is about (null:
// a new one). An open reads the conversation first (after this tab's save of
// it); once another choice came meanwhile, it gives up: it stops no answer,
// changes nothing and says nothing (whatever its read brought or how it
// failed).
const choices = new Map<string, { turn: number; id: string | null }>();
const choose = (pageId: string, id: string | null) => {
  const turn = (choices.get(pageId)?.turn ?? 0) + 1;
  choices.set(pageId, { turn, id });
  return turn;
};
const turnOf = (pageId: string) => choices.get(pageId)?.turn ?? 0;

// Conversations are the project's (listed, read, deleted there) and saved
// from their page.
const historyPath = (projectId: string) => `/projects/${projectId}/agent/conversations`;
const savePath = ({ projectId, pageId }: Where, id: string) =>
  `/projects/${projectId}/pages/${pageId}/agent/conversations/${id}`;

// Other members continue a conversation too: each save names the revision
// it is based on (kept per conversation: read with it, or returned by the
// last save), and the server refuses one based on an older revision. What
// this tab changed is told apart from what it only has a copy of by the
// messages as last saved or read here (`synced`, as saved, by id). Saves of
// a conversation go one after another.
const revisions = new Map<string, number>();
const synced = new Map<string, ReadonlyMap<string, string>>();
const saving = new Map<string, Promise<void>>();
// Whether this tab keeps a conversation's revision and saved messages (tests).
export const keepsConversation = (id: string) => revisions.has(id) || synced.has(id);
const asSaved = (messages: readonly AgentMessage[]): ReadonlyMap<string, string> =>
  new Map(savedMessages(messages).map((message) => [message.id, JSON.stringify(message)]));

// The conversation as others saved it (`theirs`) with what this tab changed
// since it last saved or read it (against `base`) on top: this tab's version
// of every message it changed or added, theirs of the rest (keeping this
// tab's own flags), in their order; then the messages only this tab has.
export function rebaseMessages(
  mine: readonly AgentMessage[],
  theirs: readonly AgentMessage[],
  base: ReadonlyMap<string, string>,
): AgentMessage[] {
  const now = asSaved(mine);
  const local = new Map(mine.map((message) => [message.id, message]));
  const changed = (id: string) => {
    const saved = now.get(id);
    return saved === undefined || saved !== base.get(id);
  };
  const known = new Set(theirs.map((message) => message.id));
  return [
    ...theirs.map((message) => {
      const own = local.get(message.id);
      if (!own) return message;
      if (changed(message.id)) return own;
      const { restored: _, lastRollback: __, ...shared } = message;
      return {
        ...shared,
        ...(own.restored && { restored: true }),
        ...(own.lastRollback && { lastRollback: own.lastRollback }),
      };
    }),
    ...mine.filter((message) => !known.has(message.id)),
  ];
}

// Messages as saved: no half-streamed answers, nothing undecided left
// pending (a reload drops the preview).
// Only the newest MAX_AGENT_IMAGES pictures keep their data (older ones keep
// their names).
export function savedMessages(messages: readonly AgentMessage[]) {
  let pictures = MAX_AGENT_IMAGES;
  return messages
    .filter((message) => !message.streaming)
    .slice(-MAX_SAVED_AGENT_MESSAGES)
    .reverse()
    .map(({ streaming: _, restored: __, lastRollback: ___, ...message }) => {
      if (!message.attachments?.some(isImageAttachment)) return message;
      const attachments = [...message.attachments].reverse().map((file) => {
        if (!isImageAttachment(file) || !file.image.data) return file;
        if (pictures > 0) {
          pictures--;
          return file;
        }
        return { ...file, image: { ...file.image, data: "" } };
      });
      return { ...message, attachments: attachments.reverse() };
    })
    .reverse();
}

// A saved conversation's messages, checked (they come back from the server
// as the client sent them, maybe from an older version).
export function loadedMessages(value: unknown): AgentMessage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): AgentMessage[] => {
    if (typeof item !== "object" || item === null) return [];
    const raw = item as Record<string, unknown>;
    if (raw.role !== "user" && raw.role !== "assistant") return [];
    if (typeof raw.id !== "string" || typeof raw.text !== "string") return [];
    const proposal = restoreProposal(raw.proposal);
    const decision =
      (["applied", "partial", "rolledback", "rejected"] as const).find(
        (value) => value === raw.decision,
      ) ?? ("dropped" as const);
    const rolledBack = Array.isArray(raw.rolledBack)
      ? raw.rolledBack.filter((n): n is number => Number.isInteger(n))
      : [];
    const rollback = raw.rollback as { by?: unknown; at?: unknown } | undefined;
    const touched = Array.isArray(raw.touched)
      ? raw.touched.filter((id): id is string => typeof id === "string")
      : [];
    const attachments = Array.isArray(raw.attachments)
      ? raw.attachments.filter(
          (file): file is AgentAttachment =>
            typeof file?.name === "string" &&
            (typeof file.text === "string" ||
              (typeof file.image?.mime === "string" && typeof file.image?.data === "string")),
        )
      : [];
    return [
      {
        id: raw.id,
        role: raw.role,
        text: raw.text,
        ...(typeof raw.selected === "number" && { selected: raw.selected }),
        ...(typeof (raw.author as { name?: unknown } | undefined)?.name === "string" && {
          author: raw.author as { id: string; name: string },
        }),
        ...(typeof raw.at === "number" && { at: raw.at }),
        ...(typeof raw.error === "string" && { error: raw.error }),
        ...(attachments.length > 0 && { attachments }),
        ...(proposal && { proposal, decision }),
        ...(rolledBack.length > 0 && { rolledBack }),
        ...(typeof rollback?.by === "string" &&
          typeof rollback.at === "string" && { rollback: { by: rollback.by, at: rollback.at } }),
        ...(touched.length > 0 && { touched }),
        ...(typeof raw.startedAt === "number" && { startedAt: raw.startedAt }),
        ...(typeof raw.finishedAt === "number" && { finishedAt: raw.finishedAt }),
        restored: true,
      },
    ];
  });
}

// What the vendor's refusal means for the user.
export function upstreamMessage(status: number | undefined, message: string): string {
  if (/credit balance|insufficient_quota|billing/i.test(message)) {
    return "У провайдера модели закончились средства на счёте. Сообщите администратору.";
  }
  if (status === 401 || status === 403) {
    return "Провайдер модели не принял ключ API. Сообщите администратору.";
  }
  if (status === 429) return "Слишком много запросов к модели. Попробуйте через минуту.";
  if (status === 529 || /overloaded/i.test(message)) {
    return "Модель перегружена. Попробуйте чуть позже.";
  }
  return `Модель вернула ошибку: ${message}`;
}

interface Outgoing {
  role: "user" | "assistant";
  text: string;
  attachments?: AgentAttachment[];
}

// The conversation as the API takes it: answers that failed are left out and
// neighbours of the same role are joined (both vendors want turns to
// alternate); attached files go with their question while they fit, the
// oldest are left out first (a note says so).
export function outgoing(messages: readonly AgentMessage[]): Outgoing[] {
  const out: Outgoing[] = [];
  for (const message of messages) {
    const note = message.decision && DECISION_NOTES[message.decision];
    const text = (note ? `${message.text.trim()}\n\n${note}` : message.text).trim();
    if (!text) continue;
    const files = message.role === "user" ? (message.attachments ?? []) : [];
    const last = out.at(-1);
    if (last?.role === message.role) {
      last.text = `${last.text}\n\n${text}`;
      if (files.length > 0) last.attachments = [...(last.attachments ?? []), ...files];
    } else {
      out.push({ role: message.role, text, ...(files.length > 0 && { attachments: files }) });
    }
  }
  const sent = out.slice(-MAX_SENT);
  const trimmed = sent[0]?.role === "assistant" ? sent.slice(1) : sent;
  let room = MAX_AGENT_ATTACHED;
  let pictures = MAX_AGENT_IMAGES;
  for (let i = trimmed.length - 1; i >= 0; i--) {
    const message = trimmed[i] as Outgoing;
    if (!message.attachments) continue;
    const kept: AgentAttachment[] = [];
    const left: string[] = [];
    for (const file of message.attachments) {
      const fits = isImageAttachment(file)
        ? file.image.data.length > 0 && pictures > 0
        : file.text.length <= room;
      if (kept.length < MAX_AGENT_ATTACHMENTS && fits) {
        kept.push(file);
        if (isImageAttachment(file)) pictures--;
        else room -= file.text.length;
      } else {
        left.push(file.name);
      }
    }
    if (left.length > 0) {
      message.text += `\n\n(Файлы ${left.map((name) => `«${name}»`).join(", ")} не отправлены: диалог слишком большой.)`;
    }
    if (kept.length > 0) message.attachments = kept;
    else delete message.attachments;
  }
  return trimmed;
}

export const useAgent = create<AgentState>()((set, get) => {
  // Gone when the conversation was reset meanwhile.
  const patch = (
    pageId: string,
    id: string,
    change: (message: AgentMessage) => Partial<AgentMessage>,
  ) =>
    set((state) => {
      const list = state.conversations[pageId];
      if (!list?.some((message) => message.id === id)) return state;
      return {
        conversations: {
          ...state.conversations,
          [pageId]: list.map((message) =>
            message.id === id ? { ...message, ...change(message) } : message,
          ),
        },
      };
    });

  // Saves `messages` as conversation `id`, on the revision this tab has. When
  // someone saved it meanwhile: reads theirs, puts this tab's changes on top,
  // saves that once more and shows it (with what changed here meanwhile).
  const persist = async (pageId: string, where: Where, id: string, messages: AgentMessage[]) => {
    const put = async (list: readonly AgentMessage[], revision: number) => {
      const title = list.find((message) => message.role === "user")?.text.trim() ?? "";
      const saved = await where.api.put<{ revision: number }>(savePath(where, id), {
        title: title.slice(0, 200),
        revision,
        messages: savedMessages(list),
      });
      revisions.set(id, saved.revision);
      synced.set(id, asSaved(list));
    };
    try {
      await put(messages, revisions.get(id) ?? 0);
      return;
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "conversation_conflict") return;
    }
    const base = synced.get(id) ?? new Map();
    const found = await where.api.get<{ content: unknown; revision: number }>(
      `${historyPath(where.projectId)}/${id}`,
    );
    const merged = rebaseMessages(messages, loadedMessages(found.content), base);
    await put(merged, found.revision);
    set((state) => {
      if (state.conversationIds[pageId] !== id) return state;
      const shown = rebaseMessages(state.conversations[pageId] ?? [], merged, asSaved(messages));
      return { conversations: { ...state.conversations, [pageId]: shown } };
    });
  };

  // A conversation's revision and messages as saved are kept while it is a
  // page's, an answer works on it or a save of it is on the way (a 409 then
  // still puts this tab's changes on top); then they go: opened again, it is
  // read anew.
  const forget = (id: string | undefined) => {
    if (!id || saving.has(id) || Object.values(get().conversationIds).includes(id)) return;
    for (const answers of working.values()) {
      for (const answer of answers) if (answer.conversation === id) return;
    }
    revisions.delete(id);
    synced.delete(id);
  };

  // Saves conversation `id` (quietly: a failed save only costs history).
  const saveAs = (pageId: string, where: Where, id: string, messages: AgentMessage[]) => {
    if (messages.length === 0) return;
    const queued = (saving.get(id) ?? Promise.resolve())
      .then(() => persist(pageId, where, id, messages))
      .catch(() => {});
    saving.set(id, queued);
    void queued.finally(() => {
      if (saving.get(id) !== queued) return;
      saving.delete(id);
      forget(id);
    });
  };

  // Saves the page's conversation.
  const save = (pageId: string) => {
    const where = places.get(pageId);
    const id = get().conversationIds[pageId];
    if (where && id) saveAs(pageId, where, id, get().conversations[pageId] ?? []);
  };

  // Stops the page's answers at work before its conversation is replaced
  // (`Working`); only those `which` picks, if given.
  const abandonAll = (
    pageId: string,
    why: string | null,
    which: (answer: Working) => boolean = () => true,
  ) => {
    const answers = [...(working.get(pageId) ?? [])].filter(which);
    if (answers.length === 0) return;
    const away: Away = { messages: get().conversations[pageId] ?? [], keep: why !== null };
    for (const answer of answers) answer.abandon(why, away);
  };

  // Clears the page's window for a new conversation, stopping its answers at
  // work first (as `reset`, without being a choice of its own).
  const clear = (pageId: string) => {
    abandonAll(pageId, NEW_CONVERSATION);
    get().stop(pageId);
    restored.add(pageId);
    forgetRecords(get().conversations[pageId]);
    const replaced = get().conversationIds[pageId];
    set((state) => {
      const { [pageId]: _, ...rest } = state.conversations;
      const { [pageId]: __, ...ids } = state.conversationIds;
      return { conversations: rest, conversationIds: ids };
    });
    forget(replaced);
  };

  return {
    conversations: {},
    conversationIds: {},
    ask: ({
      api,
      projectId,
      pageId,
      text,
      selection,
      attachments = [],
      author,
      canEdit,
      background,
    }) => {
      get().stop(pageId);
      places.set(pageId, { api, projectId, pageId });
      if (canEdit && background) backgrounds.set(pageId, background);
      else backgrounds.delete(pageId);
      restored.add(pageId);
      if (!get().conversationIds[pageId]) {
        set((state) => ({
          conversationIds: { ...state.conversationIds, [pageId]: crypto.randomUUID() },
        }));
      }
      const conversation = get().conversationIds[pageId] as string;
      // Asked here: a conversation still being opened does not replace it.
      choose(pageId, conversation);
      const before = get().conversations[pageId] ?? [];
      const question: AgentMessage = {
        id: nextId(),
        role: "user",
        text,
        ...(selection.length > 0 && { selected: selection.length }),
        ...(attachments.length > 0 && { attachments }),
        ...(author && { author }),
        at: Date.now(),
      };
      const answer: AgentMessage = {
        id: nextId(),
        role: "assistant",
        text: "",
        streaming: true,
        startedAt: Date.now(),
      };
      set((state) => ({
        conversations: { ...state.conversations, [pageId]: [...before, question, answer] },
      }));
      const controller = new AbortController();
      controllers.set(pageId, controller);
      let failed: string | undefined;
      // The answer so far, its edits blocks read from it, and its edits: the
      // ones written, and the ones that could not be (`unwritten`, by index;
      // kept to apply again, counted as not on the page).
      let full = "";
      let read = 0;
      const ids: Record<string, string> = {};
      const edits: AgentEdit[] = [];
      const unwritten: number[] = [];
      let notWritten: string | undefined;
      const touched = new Set<string>();
      let skipped = 0;
      // The schema of the page the edits are written into (this tab's until
      // one is written: the agent read the page as the server has it).
      let schema: number | undefined;
      // The conversation once it was replaced on the page while the answer
      // worked (`abandon`).
      let away: Away | null = null;
      let stoppedFor: string | null = null;
      let dropped = 0;
      let finished = false;
      const change = (fields: (message: AgentMessage) => Partial<AgentMessage>) => {
        if (!away) {
          patch(pageId, answer.id, fields);
          return;
        }
        away.messages = away.messages.map((message) =>
          message.id === answer.id ? { ...message, ...fields(message) } : message,
        );
      };
      const finish = () => {
        const stopped = stoppedFor
          ? `${stoppedFor}${dropped > 0 ? ` Не применено правок: ${dropped}.` : ""}`
          : controller.signal.aborted
            ? "Остановлено."
            : failed;
        const error = [notWritten && notApplied(notWritten), stopped].filter(Boolean).join(" ");
        change(() => ({ streaming: false, finishedAt: Date.now(), ...(error && { error }) }));
        if (!away) save(pageId);
        else if (away.keep) saveAs(pageId, { api, projectId, pageId }, conversation, away.messages);
      };
      const update = () =>
        change(() => ({
          proposal: { edits: [...edits], ids: { ...ids }, skipped, schema: schema ?? PAGE_SCHEMA },
          // Nothing written (only invalid edits so far): not applied.
          decision:
            edits.length > 0 && unwritten.length === 0
              ? "applied"
              : unwritten.length > 0 && unwritten.length < edits.length
                ? "partial"
                : "dropped",
          ...(unwritten.length > 0 &&
            unwritten.length < edits.length && {
              rolledBack: [...unwritten].sort((a, b) => a - b),
            }),
          touched: [...touched],
        }));
      const queue = editsQueue({
        pageId,
        canEdit,
        background,
        write: (applier, block, newStep) => {
          const result = applier.write(block, ids, edits.length, newStep);
          if (!result) return null;
          schema ??= pageSchema(applier.doc);
          // The proposal lists what is on the page; the rest is counted.
          const missed = new Set(result.skipped.map((skip) => skip.index));
          edits.push(...block.filter((_, index) => !missed.has(index)));
          skipped += missed.size;
          for (const id of result.touched) touched.add(id);
          // Not for an answer gone with its conversation meanwhile.
          if (get().conversations[pageId]?.some((message) => message.id === answer.id)) {
            keepRecords(answer.id, [...(undoRecords.get(answer.id) ?? []), ...result.records]);
          }
          update();
          return result.records.map((record) => record.index);
        },
        missed: (block, reason) => {
          unwritten.push(...block.map((_, index) => edits.length + index));
          edits.push(...block);
          notWritten = reason;
          update();
        },
        // Written into the background, but not saved there: kept to apply
        // again, nothing to roll back.
        lost: (indices, reason) => {
          unwritten.push(...indices);
          notWritten = reason;
          const gone = new Set(indices);
          const records = (undoRecords.get(answer.id) ?? []).filter(
            (record) => !gone.has(record.index),
          );
          if (records.length > 0) undoRecords.set(answer.id, records);
          else undoRecords.delete(answer.id);
          update();
        },
        // The answer is done once its edits are.
        idle: () => {
          working.get(pageId)?.delete(self);
          finished = true;
          finish();
          forget(conversation);
        },
      });
      const self: Working = {
        conversation,
        away: () => away,
        abandon: (why, conversationAway) => {
          if (away) {
            if (why === null) away.keep = false;
            return;
          }
          away = conversationAway;
          // Stopped already (its conversation was opened again since): it
          // stays as it was stopped.
          stoppedFor ??= why;
          controller.abort();
          if (controllers.get(pageId) === controller) controllers.delete(pageId);
          dropped += queue.cancel();
          // Saved stopped right away; again if the background's save then
          // changes what it wrote.
          if (!finished) finish();
        },
        resume: () => {
          away = null;
        },
      };
      working.set(pageId, (working.get(pageId) ?? new Set()).add(self));
      const readClosedBlocks = () => {
        const { blocks } = parseWork(full);
        for (; read < blocks.length; read++) {
          const block = blocks[read];
          if (!block?.edits) return;
          skipped += block.skipped;
          if (block.edits.length === 0) {
            // A block of invalid edits only: the card still says so.
            if (block.skipped > 0) update();
            continue;
          }
          for (const edit of block.edits) {
            if ((edit.op === "add" || edit.op === "connect") && edit.key && !ids[edit.key]) {
              ids[edit.key] = crypto.randomUUID();
            }
          }
          queue.push(block.edits);
        }
      };
      void api
        .postLines(
          `/projects/${projectId}/pages/${pageId}/agent`,
          { messages: outgoing([...before, question]), selection },
          (line) => {
            // Stopped: the rest is not read.
            if (controller.signal.aborted) return;
            const event = line as {
              delta?: string;
              error?: { code?: string; message?: string; status?: number };
            };
            if (event.delta) {
              full += event.delta;
              patch(pageId, answer.id, () => ({ text: full }));
              readClosedBlocks();
            }
            if (event.error) {
              failed =
                event.error.code === "agent_upstream"
                  ? upstreamMessage(event.error.status, event.error.message ?? "")
                  : event.error.code === "agent_timeout"
                    ? "Агент отвечал дольше 5 минут, ответ остановлен. Попробуйте разбить вопрос на части."
                    : "Агент не ответил. Попробуйте ещё раз.";
            }
          },
          controller.signal,
        )
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          failed = error instanceof ApiError ? error.message : "Нет связи с сервером.";
        })
        .finally(() => {
          if (controllers.get(pageId) === controller) controllers.delete(pageId);
          queue.end();
        });
    },
    stop: (pageId) => {
      controllers.get(pageId)?.abort();
      controllers.delete(pageId);
    },
    rollBack: (pageId, messageId, by, indices) => {
      const records = undoRecords.get(messageId) ?? [];
      const message = get().conversations[pageId]?.find((m) => m.id === messageId);
      const done = new Set(message?.rolledBack ?? []);
      // What hangs on the new elements of the picked edits goes with them.
      const wanted = withDependentEdits(
        records,
        indices ?? records.map((record) => record.index),
      ).filter((i) => !done.has(i));
      const picked = records.filter((record) => wanted.includes(record.index));
      if (picked.length === 0) return;
      onPage(
        pageId,
        (applier) => {
          const result = applier.rollback(picked);
          if (!result) return;
          const total = message?.proposal?.edits.length ?? 0;
          // An edit counts as rolled back only when all it did is undone; one
          // someone changed since (wholly or in part) stays applied, its
          // record keeping what is left of it, so «Откатить всё» can try it
          // again.
          const rolledBack = [...done, ...result.reverted].sort((a, b) => a - b);
          const left = new Map(result.left.map((record) => [record.index, record]));
          undoRecords.set(
            messageId,
            records.flatMap((record) =>
              !wanted.includes(record.index) ? [record] : (left.get(record.index) ?? []),
            ),
          );
          patch(pageId, messageId, (last) => ({
            rolledBack,
            decision:
              rolledBack.length >= total
                ? "rolledback"
                : rolledBack.length > 0
                  ? "partial"
                  : last.decision,
            ...(result.reverted.length > 0 && {
              rollback: { by, at: new Date().toISOString() },
            }),
            lastRollback: {
              tried: picked.length,
              reverted: result.reverted.length,
              conflicts: result.conflicts.map(({ name, reason, by }) => ({
                name,
                reason,
                ...(by && { by }),
              })),
            },
          }));
          save(pageId);
        },
        (reason) => patch(pageId, messageId, () => ({ error: `Не удалось откатить: ${reason}.` })),
      );
    },
    reapply: (pageId, messageId) => {
      const proposal = get().conversations[pageId]?.find((m) => m.id === messageId)?.proposal;
      if (!proposal) return;
      // New elements get new ids (the old ones may still be on the page).
      const ids = Object.fromEntries(
        Object.keys(proposal.ids).map((key) => [key, crypto.randomUUID()]),
      );
      onPage(
        pageId,
        (applier) => {
          // Made for another version of the page: not written (the panel
          // does not offer it; this keeps it so).
          const stale = reapplyBlocked({ proposal }, pageSchema(applier.doc));
          if (stale) {
            patch(pageId, messageId, () => ({ error: `${stale}.` }));
            return;
          }
          const result = applier.write(proposal.edits, ids, 0, true);
          if (!result) return;
          keepRecords(messageId, result.records);
          const missed = new Set(result.skipped.map((skip) => skip.index));
          patch(pageId, messageId, (last) => ({
            proposal: {
              edits: proposal.edits.filter((_, index) => !missed.has(index)),
              ids,
              skipped: proposal.skipped + missed.size,
              ...(proposal.schema !== undefined && { schema: proposal.schema }),
            },
            decision: "applied",
            rolledBack: [],
            lastRollback: undefined,
            error: withoutNotApplied(last.error),
            touched: result.touched,
            restored: false,
          }));
          save(pageId);
        },
        (reason) => patch(pageId, messageId, () => ({ error: notApplied(reason) })),
      );
    },
    show: (pageId, messageId) => {
      const message = get().conversations[pageId]?.find((m) => m.id === messageId);
      if (message?.touched) appliers.get(pageId)?.show(message.touched);
    },
    reset: (pageId) => {
      choose(pageId, null);
      clear(pageId);
    },
    open: async (where) => {
      const { pageId, id } = where;
      const turn = choose(pageId, id);
      // Nothing else chosen on the page since.
      const wanted = () => turnOf(pageId) === turn;
      // Its answers on the page: at work on it there, or stopped when it was
      // replaced and still finishing (`away`).
      const answers = [...(working.get(pageId) ?? [])].filter(
        (answer) => answer.conversation === id,
      );
      // Open already, the agent at work on it: it goes on.
      if (get().conversationIds[pageId] === id && answers.some((answer) => !answer.away())) {
        return true;
      }
      places.set(pageId, where);
      restored.add(pageId);
      try {
        // What this tab is still saving of it (a stopped answer saves itself
        // so) is read back with it.
        await saving.get(id);
        if (!wanted()) return null;
        const base = synced.get(id) ?? new Map<string, string>();
        const found = await where.api.get<{ content: unknown; revision?: number }>(
          `${historyPath(where.projectId)}/${id}`,
        );
        // Something else was chosen meanwhile: it stays, what came is dropped.
        if (!wanted()) return null;
        abandonAll(pageId, OTHER_CONVERSATION, (answer) => answer.conversation !== id);
        get().stop(pageId);
        forgetRecords(get().conversations[pageId]);
        const loaded = loadedMessages(found.content);
        // What its stopped answers changed since it was saved (or what did not
        // get saved) goes on top, as on a save that meets a newer version.
        const left = answers.map((answer) => answer.away()).find((away) => away !== null);
        const messages = left
          ? rebaseMessages(left.messages, loaded, base).map((message) => ({
              ...message,
              restored: true,
            }))
          : loaded;
        revisions.set(id, found.revision ?? 0);
        synced.set(id, asSaved(loaded));
        const replaced = get().conversationIds[pageId];
        set((state) => ({
          conversations: { ...state.conversations, [pageId]: messages },
          conversationIds: { ...state.conversationIds, [pageId]: id },
        }));
        forget(replaced);
        for (const answer of answers) answer.resume();
        return true;
      } catch {
        return wanted() ? false : null;
      }
    },
    restore: async (where) => {
      const { pageId } = where;
      if (restored.has(pageId) || get().conversations[pageId]?.length) return;
      restored.add(pageId);
      places.set(pageId, where);
      const turn = turnOf(pageId);
      try {
        // My latest conversation on this page.
        const list = await where.api.get<SavedConversation[]>(
          `${historyPath(where.projectId)}?page=${pageId}&mine=1`,
        );
        const latest = list[0];
        // Chosen something meanwhile (asked, opened another): that stays.
        if (latest && turnOf(pageId) === turn) {
          await get().open({ ...where, id: latest.id });
        }
      } catch {
        // No history: a new conversation.
      }
    },
    remove: async (where) => {
      const { pageId, id } = where;
      // The page's window was last asked for it (to open or to go on with):
      // no longer, as after «Новый диалог».
      if (choices.get(pageId)?.id === id) choose(pageId, null);
      await where.api.delete(`${historyPath(where.projectId)}/${id}`);
      revisions.delete(id);
      synced.delete(id);
      // Its answers at work stop without saving it again.
      abandonAll(pageId, null, (answer) => answer.conversation === id);
      // Still shown: the window clears (a conversation chosen since and still
      // being read opens as it comes).
      if (get().conversationIds[pageId] === id) clear(pageId);
    },
  };
});
