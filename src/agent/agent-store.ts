import {
  type AgentAttachment,
  isImageAttachment,
  MAX_AGENT_ATTACHED,
  MAX_AGENT_ATTACHMENTS,
  MAX_AGENT_IMAGES,
  MAX_SAVED_AGENT_MESSAGES,
} from "@shared/schemas";
import { create } from "zustand";
import { type ApiClient, ApiError } from "@/api/client";
import { type Proposal, restoreProposal, splitAnswer } from "./edits";

// The conversation with the agent on each page. The answer streams into the
// last message; each finished answer and each decision on a proposal is
// saved for its owner (`/agent/conversations/:id`), the latest one opens again
// after a reload, older ones from «История диалогов».

export interface AgentMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  // How many elements were selected when the question was asked.
  selected?: number;
  // Files attached to a question, as text.
  attachments?: AgentAttachment[];
  // The answer is still coming.
  streaming?: boolean;
  // Why the answer stopped short (Russian, for the user).
  error?: string;
  // The edits the answer proposes, and what the user did with them.
  proposal?: Proposal;
  decision?: Decision;
  // Opened from history (its edits are no longer in this tab's undo).
  restored?: boolean;
}

// "dropped": a newer question came before the proposal was decided.
export type Decision = "pending" | "applied" | "rejected" | "dropped";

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
      text: string;
      selection: readonly string[];
      attachments?: AgentAttachment[];
    },
  ): void;
  stop(pageId: string): void;
  reset(pageId: string): void;
  decide(pageId: string, messageId: string, decision: Decision): void;
  // Opens a saved conversation (false: it is gone).
  open(where: Where & { id: string }): Promise<boolean>;
  // Once per page and tab: the latest saved conversation, when nothing is open.
  restore(where: Where): Promise<void>;
  remove(where: Where & { id: string }): Promise<void>;
}

export interface SavedConversation {
  id: string;
  title: string;
  messages: number;
  updatedAt: string;
}

// The proposal still waiting on the page, if any.
export function pendingProposal(messages: readonly AgentMessage[] | undefined) {
  const message = messages?.findLast((m) => m.proposal && m.decision === "pending");
  return message?.proposal ? { id: message.id, proposal: message.proposal } : null;
}

// What the agent is doing on a page, for «Кто онлайн» (null: nothing).
export function activityOf(messages: readonly AgentMessage[] | undefined): string | null {
  const last = messages?.at(-1);
  if (last?.role === "assistant" && last.streaming) {
    return last.text.includes("<edits>") ? "готовит правки" : "отвечает";
  }
  return pendingProposal(messages) ? "ждёт решения по правкам" : null;
}

const DECISION_NOTES: Partial<Record<Decision, string>> = {
  applied: "(Пользователь применил эти правки.)",
  rejected: "(Пользователь отклонил эти правки.)",
  dropped: "(Правки не применялись.)",
};

const MAX_SENT = 40;
const controllers = new Map<string, AbortController>();
const nextId = () => crypto.randomUUID();
// Where each page's conversation is saved to, and the pages restored already.
const places = new Map<string, Where>();
const restored = new Set<string>();

const conversationsPath = ({ projectId, pageId }: Where) =>
  `/projects/${projectId}/pages/${pageId}/agent/conversations`;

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
    .map(({ streaming: _, restored: __, ...message }) => {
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
      raw.decision === "applied" || raw.decision === "rejected" ? raw.decision : "dropped";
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
        ...(typeof raw.error === "string" && { error: raw.error }),
        ...(attachments.length > 0 && { attachments }),
        ...(proposal && { proposal, decision }),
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

  // Saves the page's conversation (quietly: a failed save only costs history).
  const save = (pageId: string) => {
    const where = places.get(pageId);
    const id = get().conversationIds[pageId];
    const messages = get().conversations[pageId] ?? [];
    if (!where || !id || messages.length === 0) return;
    const title = messages.find((message) => message.role === "user")?.text.trim() ?? "";
    void where.api
      .put(`${conversationsPath(where)}/${id}`, {
        title: title.slice(0, 200),
        messages: savedMessages(messages),
      })
      .catch(() => {});
  };

  return {
    conversations: {},
    conversationIds: {},
    ask: ({ api, projectId, pageId, text, selection, attachments = [] }) => {
      get().stop(pageId);
      places.set(pageId, { api, projectId, pageId });
      restored.add(pageId);
      if (!get().conversationIds[pageId]) {
        set((state) => ({
          conversationIds: { ...state.conversationIds, [pageId]: crypto.randomUUID() },
        }));
      }
      const before = (get().conversations[pageId] ?? []).map((message) =>
        message.decision === "pending" ? { ...message, decision: "dropped" as const } : message,
      );
      const question: AgentMessage = {
        id: nextId(),
        role: "user",
        text,
        ...(selection.length > 0 && { selected: selection.length }),
        ...(attachments.length > 0 && { attachments }),
      };
      const answer: AgentMessage = { id: nextId(), role: "assistant", text: "", streaming: true };
      set((state) => ({
        conversations: { ...state.conversations, [pageId]: [...before, question, answer] },
      }));
      const controller = new AbortController();
      controllers.set(pageId, controller);
      let failed: string | undefined;
      void api
        .postLines(
          `/projects/${projectId}/pages/${pageId}/agent`,
          { messages: outgoing([...before, question]), selection },
          (line) => {
            const event = line as {
              delta?: string;
              error?: { code?: string; message?: string; status?: number };
            };
            if (event.delta)
              patch(pageId, answer.id, (last) => ({ text: last.text + event.delta }));
            if (event.error) {
              failed =
                event.error.code === "agent_upstream"
                  ? upstreamMessage(event.error.status, event.error.message ?? "")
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
          patch(pageId, answer.id, (last) => {
            const { proposal } = splitAnswer(last.text);
            return {
              streaming: false,
              ...(failed && { error: failed }),
              ...(controller.signal.aborted && { error: "Остановлено." }),
              ...(proposal && { proposal, decision: "pending" as const }),
            };
          });
          save(pageId);
        });
    },
    stop: (pageId) => {
      controllers.get(pageId)?.abort();
      controllers.delete(pageId);
    },
    decide: (pageId, messageId, decision) => {
      patch(pageId, messageId, () => ({ decision }));
      save(pageId);
    },
    reset: (pageId) => {
      get().stop(pageId);
      restored.add(pageId);
      set((state) => {
        const { [pageId]: _, ...rest } = state.conversations;
        const { [pageId]: __, ...ids } = state.conversationIds;
        return { conversations: rest, conversationIds: ids };
      });
    },
    open: async (where) => {
      const { pageId, id } = where;
      places.set(pageId, where);
      restored.add(pageId);
      try {
        const found = await where.api.get<{ content: unknown }>(
          `${conversationsPath(where)}/${id}`,
        );
        get().stop(pageId);
        set((state) => ({
          conversations: { ...state.conversations, [pageId]: loadedMessages(found.content) },
          conversationIds: { ...state.conversationIds, [pageId]: id },
        }));
        return true;
      } catch {
        return false;
      }
    },
    restore: async (where) => {
      const { pageId } = where;
      if (restored.has(pageId) || get().conversations[pageId]?.length) return;
      restored.add(pageId);
      places.set(pageId, where);
      try {
        const list = await where.api.get<SavedConversation[]>(conversationsPath(where));
        const latest = list[0];
        // Asked something meanwhile: that conversation stays.
        if (latest && !get().conversations[pageId]?.length) {
          await get().open({ ...where, id: latest.id });
        }
      } catch {
        // No history: a new conversation.
      }
    },
    remove: async (where) => {
      await where.api.delete(`${conversationsPath(where)}/${where.id}`);
      if (get().conversationIds[where.pageId] === where.id) get().reset(where.pageId);
    },
  };
});
