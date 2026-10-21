import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { stream } from "hono/streaming";
import { outcomeOf } from "../../../shared/agent-history.ts";
import { type ImageSize, rasterSize } from "../../../shared/image-size.ts";
import type { RawNode } from "../../../shared/preview.ts";
import {
  type AgentTextAttachment,
  agentConversationSchema,
  agentRequestSchema,
  isImageAttachment,
  MAX_AGENT_IMAGE_SIDE,
  MAX_SAVED_AGENT_ATTACHED,
} from "../../../shared/schemas.ts";
import { inputBound } from "../../agent/cost.ts";
import { attachedText, mergeMessages } from "../../agent/history.ts";
import type { AgentLimiter, LimitCode } from "../../agent/limits.ts";
import {
  type ChatImage,
  type ChatStream,
  type ChatUsage,
  LlmError,
  MAX_OUTPUT_TOKENS,
} from "../../agent/llm.ts";
import { blockElsewhere, describePage } from "../../agent/page-text.ts";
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
  // What the agent may cost: requests per user, tokens a day per project,
  // per user and in total.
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
  agent_user_budget_exhausted: "you have used up your agent tokens for today",
  agent_total_budget_exhausted: "the agent has used up everyone's tokens for today",
  agent_request_too_large: "the question with its files may take more tokens than a day's budget",
};

// A picture's size from its header, within what the browser scales it to
// (fitImage): the vendor sees this much, so it may cost so much at most
// (agent/cost.ts). Anything else is refused before the vendor is asked.
function pictureSize({ mime, data }: ChatImage): ImageSize {
  const raster = rasterSize(Buffer.from(data, "base64"));
  if (!raster?.size || `image/${raster.type}` !== mime) {
    throw new ValidationError("messages", "Картинка повреждена или не того формата");
  }
  const { width, height } = raster.size;
  if (Math.max(width, height) > MAX_AGENT_IMAGE_SIDE) {
    throw new ValidationError(
      "messages",
      `Картинка больше ${MAX_AGENT_IMAGE_SIDE} px по длинной стороне — прикрепите её заново`,
    );
  }
  return raster.size;
}

// What a request is charged: what the vendor billed, when it said so at the
// end of the answer (`final`); else — the answer cut short, failed or
// stopped, its usage unknown or partial — its whole reservation (or the
// input it reported plus the answer's cap, if that is more), never a guess
// from what was seen of the answer.
function charge(usage: ChatUsage, reserved: number) {
  if (usage.final && usage.input !== undefined && usage.output !== undefined) {
    return { tokens: usage.input + usage.output, known: true };
  }
  return { tokens: Math.max(reserved, (usage.input ?? 0) + MAX_OUTPUT_TOKENS), known: false };
}

const limit = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new HttpError(413, "body_too_large", "the conversation is too large", {
        limit: maxSize,
      });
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
    const nodes = await agent.readPage(pageId);
    // Participants standing for blocks of other pages are named from the
    // project's block index (read only when the page has any).
    const crossPage = nodes.some(
      (node) =>
        node.type === "sequence" && JSON.stringify(node.sequence ?? null).includes('"refPage"'),
    );
    const index = crossPage ? await store.listProjectBlocks(projectId) : [];
    const system = agentSystem(
      describePage(
        page.name,
        nodes,
        selection,
        blockElsewhere(index),
        // Instances are described as their components show them.
        await store.listComponents(projectId),
      ),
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
    // most this request may use — an upper bound on its input and the
    // answer's cap — is reserved of the day's budgets (the project's, the
    // user's, everyone's) before the vendor is asked.
    const input = inputBound(
      { provider: agent.provider, model: agent.model },
      system,
      sent.map((message) => ({ text: message.text, images: message.images?.map(pictureSize) })),
    );
    const reserved = input + MAX_OUTPUT_TOKENS;
    const user = c.get("user");
    const slot = await agent.limiter.acquire(user.id, projectId, reserved);
    if (!slot.ok && slot.code === "agent_request_too_large") {
      throw new HttpError(413, slot.code, LIMIT_MESSAGES[slot.code], {
        limit: slot.limit,
        tokens: reserved,
      });
    }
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
      try {
        const onUsage = (reported: ChatUsage) => {
          usage = reported;
        };
        for await (const delta of agent.chat({ system, messages: sent, signal, onUsage })) {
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
        // The charge replaces the reservation, whatever the ending (an
        // error, the client gone, the time up). When settling fails, the
        // reservation stays counted — unless the script ran before the reply
        // was lost (a replay of it then changes nothing; limits.ts).
        const charged = charge(usage, reserved);
        const spent = `input=${usage.input ?? "?"} output=${usage.output ?? "?"}`;
        if ((usage.input ?? 0) > input || (usage.input ?? 0) + (usage.output ?? 0) > reserved) {
          // Cannot be, by agent/cost.ts — unless a tokenizer or a picture
          // formula broke its assumptions: charged as reported all the same.
          console.warn(
            `agent usage over its bound: project=${projectId} user=${user.id} provider=${agent.provider} model=${agent.model} inputBound=${input} reserved=${reserved} ${spent}`,
          );
        }
        await slot
          .settle(charged.tokens)
          .catch((error: unknown) =>
            console.warn(
              "agent usage settlement unconfirmed: its reservation stays counted unless Redis ran it",
              error,
            ),
          );
        console.info(
          `agent request: project=${projectId} user=${user.id} provider=${agent.provider} model=${agent.model} ${spent} reserved=${reserved} charged=${charged.tokens}${charged.known ? "" : " (usage unknown: reservation kept)"}`,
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
