import { create } from "zustand";
import { type ApiClient, ApiError } from "@/api/client";
import { type Proposal, splitAnswer } from "./edits";

// The conversation with the agent on each page, for this tab only (history
// across sessions comes later). The answer streams into the last message.

export interface AgentMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  // How many elements were selected when the question was asked.
  selected?: number;
  // The answer is still coming.
  streaming?: boolean;
  // Why the answer stopped short (Russian, for the user).
  error?: string;
  // The edits the answer proposes, and what the user did with them.
  proposal?: Proposal;
  decision?: Decision;
}

// "dropped": a newer question came before the proposal was decided.
export type Decision = "pending" | "applied" | "rejected" | "dropped";

interface AgentState {
  conversations: Record<string, AgentMessage[]>;
  ask(input: {
    api: ApiClient;
    projectId: string;
    pageId: string;
    text: string;
    selection: readonly string[];
  }): void;
  stop(pageId: string): void;
  reset(pageId: string): void;
  decide(pageId: string, messageId: string, decision: Decision): void;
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
let counter = 0;
const nextId = () => `m${++counter}`;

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

// The conversation as the API takes it: answers that failed are left out and
// neighbours of the same role are joined (both vendors want turns to alternate).
export function outgoing(messages: readonly AgentMessage[]) {
  const out: { role: "user" | "assistant"; text: string }[] = [];
  for (const message of messages) {
    const note = message.decision && DECISION_NOTES[message.decision];
    const text = (note ? `${message.text.trim()}\n\n${note}` : message.text).trim();
    if (!text) continue;
    const last = out.at(-1);
    if (last?.role === message.role) last.text = `${last.text}\n\n${text}`;
    else out.push({ role: message.role, text });
  }
  const sent = out.slice(-MAX_SENT);
  return sent[0]?.role === "assistant" ? sent.slice(1) : sent;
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

  return {
    conversations: {},
    ask: ({ api, projectId, pageId, text, selection }) => {
      get().stop(pageId);
      const before = (get().conversations[pageId] ?? []).map((message) =>
        message.decision === "pending" ? { ...message, decision: "dropped" as const } : message,
      );
      const question: AgentMessage = {
        id: nextId(),
        role: "user",
        text,
        ...(selection.length > 0 && { selected: selection.length }),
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
        });
    },
    stop: (pageId) => {
      controllers.get(pageId)?.abort();
      controllers.delete(pageId);
    },
    decide: (pageId, messageId, decision) => patch(pageId, messageId, () => ({ decision })),
    reset: (pageId) => {
      get().stop(pageId);
      set((state) => {
        const { [pageId]: _, ...rest } = state.conversations;
        return { conversations: rest };
      });
    },
  };
});
