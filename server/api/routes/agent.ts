import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { stream } from "hono/streaming";
import type { RawNode } from "../../../shared/preview.ts";
import {
  type AgentTextAttachment,
  agentConversationSchema,
  agentRequestSchema,
  isImageAttachment,
} from "../../../shared/schemas.ts";
import { type ChatStream, LlmError } from "../../agent/llm.ts";
import { describePage } from "../../agent/page-text.ts";
import { agentSystem, withAttachments } from "../../agent/prompt.ts";
import type { AgentProvider } from "../../config.ts";
import { can } from "../../permissions.ts";
import { type Env, pathId, type RouteDeps, readBody, requireRole } from "../context.ts";
import { HttpError, notFound } from "../errors.ts";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

import { parseInput } from "../validate.ts";

export interface AgentDeps {
  provider: AgentProvider;
  model: string;
  chat: ChatStream;
  // The page's nodes as they are now (the live document when it is open).
  readPage(pageId: string): Promise<RawNode[]>;
}

// Attached files make requests and saved conversations large.
export const AGENT_BODY_LIMIT = 16 * 1024 * 1024;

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
    const signal = c.req.raw.signal;
    c.header("content-type", "application/x-ndjson; charset=utf-8");
    c.header("cache-control", "no-store");
    return stream(c, async (out) => {
      const send = (line: unknown) => out.write(`${JSON.stringify(line)}\n`);
      try {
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
        for await (const delta of agent.chat({ system, messages: sent, signal })) {
          if (out.aborted) return;
          await send({ delta });
        }
        await send({ done: true });
      } catch (error) {
        if (signal.aborted || out.aborted) return;
        console.error("agent request failed", error);
        await send({
          error:
            error instanceof LlmError
              ? { code: "agent_upstream", message: error.message, status: error.status }
              : { code: "agent_failed", message: "the agent did not answer" },
        });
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
      const saved = await store.saveConversation({ id, projectId, pageId, userId, ...body });
      if (!saved) {
        throw notFound("conversation");
      }
      return c.body(null, 204);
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
