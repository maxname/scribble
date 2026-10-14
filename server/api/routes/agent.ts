import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { stream } from "hono/streaming";
import { outcomeOf } from "../../../shared/agent-history.ts";
import type { RawNode } from "../../../shared/preview.ts";
import {
  type AgentTextAttachment,
  agentConversationSchema,
  agentRequestSchema,
  isImageAttachment,
  MAX_SAVED_AGENT_ATTACHED,
} from "../../../shared/schemas.ts";
import { attachedText, mergeMessages } from "../../agent/history.ts";
import type { AgentLimiter, LimitCode } from "../../agent/limits.ts";
import {
  type ChatMessage,
  type ChatStream,
  type ChatUsage,
  LlmError,
  MAX_OUTPUT_TOKENS,
} from "../../agent/llm.ts";
import { describePage } from "../../agent/page-text.ts";
import { agentSystem, withAttachments } from "../../agent/prompt.ts";
import type { AgentProvider } from "../../config.ts";
import { can } from "../../permissions.ts";
import { type Env, pathId, type RouteDeps, readBody, requireRole } from "../context.ts";
import { HttpError, notFound } from "../errors.ts";
import { parseInput, ValidationError } from "../validate.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AgentDeps {
  provider: AgentProvider;
  model: string;
  chat: ChatStream;
  // The page's nodes as they are now (the live document when it is open).
  readPage(pageId: string): Promise<RawNode[]>;
  // What the agent may cost: requests per user, tokens per project.
  limiter: AgentLimiter;
  // The longest an answer may stream (MAX_STREAM_MS).
  maxStreamMs?: number;
}

// Attached files make requests and saved conversations large.
export const AGENT_BODY_LIMIT = 16 * 1024 * 1024;

// An answer still streaming after this is stopped (its slot's lease,
// DEFAULT_LEASE_MS in agent/limits.ts, is longer).
export const MAX_STREAM_MS = 5 * 60_000;

const LIMIT_MESSAGES: Record<LimitCode, string> = {
  agent_rate_limited: "too many questions to the agent in a minute",
  agent_busy: "the agent is already answering you as many times at once as it may",
  agent_budget_exhausted: "the project has used up the agent's tokens for today",
};

// A request's input before it is sent (for its reservation), and usage the
// vendor did not report, roughly: ~3 characters a token (Russian takes more
// tokens than English), a picture ~1600 tokens.
const estimateTokens = (characters: number) => Math.ceil(characters / 3);
const estimateInput = (system: string, messages: readonly ChatMessage[]) =>
  estimateTokens(system.length + messages.reduce((sum, message) => sum + message.text.length, 0)) +
  1600 * messages.reduce((sum, message) => sum + (message.images?.length ?? 0), 0);

const limit = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new HttpError(413, "too_large", "the conversation is too large");
    },
  });

export function registerAgentRoutes(
  app: Hono<Env>,
  { store, agent }: RouteDeps & { agent?: AgentDeps },
) {
  // Whether the administrator turned the agent on (the UI hides it otherwise).
  app.get("/api/agent", (c) =>
    c.json(
      agent ? { enabled: true, provider: agent.provider, model: agent.model } : { enabled: false },
    ),
  );

  // Answers about a page. The response streams NDJSON: {delta} pieces of the
  // answer, then {done} or {error}. Closing the request stops the model.
  app.post("/api/projects/:pid/pages/:id/agent", limit(AGENT_BODY_LIMIT), async (c) => {
    const projectId = pathId(c, "pid", "project");
    const pageId = pathId(c, "id", "page");
    const role = await requireRole(c, store, projectId, "agent:ask");
    if (!agent) {
      throw new HttpError(503, "agent_disabled", "the agent is not configured");
    }
    const { messages, selection } = parseInput(agentRequestSchema, await readBody(c));
    const page = await store.getPage(projectId, pageId);
    if (!page) {
      throw notFound("page");
    }
    // Editors get proposals (applied in the browser, through their own
    // connection, so the collab permissions still hold).
    const system = agentSystem(
      describePage(page.name, await agent.readPage(pageId), selection),
      can(role, "page:edit"),
    );
    const sent = messages.map(({ role, text, attachments = [] }) => {
      const images = attachments.filter(isImageAttachment);
      const files = attachments.filter(
        (file): file is AgentTextAttachment => !isImageAttachment(file),
      );
      return {
        role,
        text: withAttachments(
          text,
          files,
          images.map((image) => image.name),
        ),
        ...(images.length > 0 && { images: images.map((image) => image.image) }),
      };
    });
    // Within the user's and the project's limits (viewers ask too): the
    // most this request may use — its input and the answer's cap — is
    // reserved of the project's day before the vendor is asked.
    const user = c.get("user");
    const slot = await agent.limiter.acquire(
      user.id,
      projectId,
      estimateInput(system, sent) + MAX_OUTPUT_TOKENS,
    );
    if (!slot.ok) {
      c.header("Retry-After", String(slot.retryAfter));
      throw new HttpError(429, slot.code, LIMIT_MESSAGES[slot.code], {
        retryAfter: slot.retryAfter,
        limit: slot.limit,
      });
    }
    // The vendor's request ends with the client's, or when it runs too long.
    const closed = c.req.raw.signal;
    const timer = new AbortController();
    const timeout = setTimeout(
      () => timer.abort(new Error("the answer took too long")),
      agent.maxStreamMs ?? MAX_STREAM_MS,
    );
    const signal = AbortSignal.any([closed, timer.signal]);
    c.header("content-type", "application/x-ndjson; charset=utf-8");
    c.header("cache-control", "no-store");
    return stream(c, async (out) => {
      const send = (line: unknown) => out.write(`${JSON.stringify(line)}\n`);
      let usage: ChatUsage = {};
      let answered = 0;
      try {
        const onUsage = (reported: ChatUsage) => {
          usage = reported;
        };
        for await (const delta of agent.chat({ system, messages: sent, signal, onUsage })) {
          answered += delta.length;
          if (out.aborted) return;
          await send({ delta });
        }
        await send({ done: true });
      } catch (error) {
        if (closed.aborted || out.aborted) return;
        if (timer.signal.aborted) {
          await send({ error: { code: "agent_timeout", message: "the answer took too long" } });
          return;
        }
        console.error("agent request failed", error);
        await send({
          error:
            error instanceof LlmError
              ? { code: "agent_upstream", message: error.message, status: error.status }
              : { code: "agent_failed", message: "the agent did not answer" },
        });
      } finally {
        clearTimeout(timeout);
        // What it used replaces the reservation, whatever the ending (an
        // error, the client gone, the time up). What the vendor did not
        // report (a stream cut short) is estimated. When settling fails, the
        // reservation stays counted.
        const input = usage.input ?? estimateInput(system, sent);
        const output = usage.output ?? estimateTokens(answered);
        const estimated = usage.input === undefined || usage.output === undefined;
        await slot
          .settle(input + output)
          .catch((error: unknown) =>
            console.warn("agent usage not settled, its reservation stays counted", error),
          );
        console.info(
          `agent request: project=${projectId} user=${user.id} provider=${agent.provider} model=${agent.model} input=${input} output=${output}${estimated ? " (estimated)" : ""}`,
        );
      }
    });
  });

  // The project's conversations with the agent: every member reads them and
  // continues them; their author deletes them.
  const projectOf = async (c: Parameters<typeof pathId>[0]) => {
    const projectId = pathId(c, "pid", "project");
    await requireRole(c, store, projectId, "agent:ask");
    return { projectId, userId: c.get("user").id };
  };

  app.get("/api/projects/:pid/agent/conversations", async (c) => {
    const { projectId, userId } = await projectOf(c);
    const page = c.req.query("page");
    return c.json(
      await store.listConversations(projectId, {
        ...(page && uuidPattern.test(page) && { pageId: page }),
        ...(c.req.query("mine") === "1" && { userId }),
        query: (c.req.query("q") ?? "").slice(0, 200),
      }),
    );
  });

  app.get("/api/projects/:pid/agent/conversations/:cid", async (c) => {
    const { projectId } = await projectOf(c);
    const found = await store.getConversation(projectId, pathId(c, "cid", "conversation"));
    if (!found) {
      throw notFound("conversation");
    }
    return c.json(found);
  });

  // Saves a conversation after an answer or a rollback: merged into what is
  // stored (history.ts — what was said, by whom and when stays; questions
  // are signed with the caller), based on the revision the client read.
  // Answers {revision}; 409 when someone saved it meanwhile.
  app.put(
    "/api/projects/:pid/pages/:id/agent/conversations/:cid",
    limit(AGENT_BODY_LIMIT),
    async (c) => {
      const { projectId, userId } = await projectOf(c);
      const pageId = pathId(c, "id", "page");
      if (!(await store.getPage(projectId, pageId))) {
        throw notFound("page");
      }
      const id = pathId(c, "cid", "conversation");
      const body = parseInput(agentConversationSchema, await readBody(c));
      const { name } = c.get("user");
      const result = await store.saveConversation(
        { id, projectId, pageId, userId, revision: body.revision },
        (stored) => {
          const messages = mergeMessages(
            stored?.messages ?? [],
            body.messages,
            { id: userId, name },
            new Date(),
          );
          if (messages.length === 0) {
            throw new ValidationError("messages", "Пустой диалог");
          }
          if (attachedText(messages) > MAX_SAVED_AGENT_ATTACHED) {
            throw new ValidationError("messages", "Вложения слишком большие");
          }
          const first = messages.find((message) => message.role === "user")?.text;
          return {
            title:
              stored?.title ??
              (typeof first === "string" ? first.trim().slice(0, 200) : body.title),
            messages,
            ...outcomeOf(messages),
          };
        },
      );
      if (result.status === "missing") {
        throw notFound("conversation");
      }
      if (result.status === "conflict") {
        throw new HttpError(
          409,
          "conversation_conflict",
          "the conversation was saved by someone else meanwhile",
          { revision: result.revision },
        );
      }
      return c.json({ revision: result.revision });
    },
  );

  app.delete("/api/projects/:pid/agent/conversations/:cid", async (c) => {
    const { projectId, userId } = await projectOf(c);
    if (!(await store.deleteConversation(projectId, userId, pathId(c, "cid", "conversation")))) {
      throw notFound("conversation");
    }
    return c.body(null, 204);
  });
}
