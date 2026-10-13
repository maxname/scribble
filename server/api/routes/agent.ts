import type { Hono } from "hono";
import { stream } from "hono/streaming";
import type { RawNode } from "../../../shared/preview.ts";
import { agentRequestSchema } from "../../../shared/schemas.ts";
import { type ChatStream, LlmError } from "../../agent/llm.ts";
import { describePage } from "../../agent/page-text.ts";
import { agentSystem } from "../../agent/prompt.ts";
import type { AgentProvider } from "../../config.ts";
import { can } from "../../permissions.ts";
import { type Env, pathId, type RouteDeps, readBody, requireRole } from "../context.ts";
import { HttpError, notFound } from "../errors.ts";
import { parseInput } from "../validate.ts";

export interface AgentDeps {
  provider: AgentProvider;
  model: string;
  chat: ChatStream;
  // The page's nodes as they are now (the live document when it is open).
  readPage(pageId: string): Promise<RawNode[]>;
}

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
  app.post("/api/projects/:pid/pages/:id/agent", async (c) => {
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
        for await (const delta of agent.chat({ system, messages, signal })) {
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
}
