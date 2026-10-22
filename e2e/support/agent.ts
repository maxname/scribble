// The agent, played by the test: no model is called. `GET /api/agent` says
// it is on (with a model), and each question (`POST …/pages/:id/agent`) gets
// the next reply the test queued — a whole answer, an error response, or an
// answer streamed as the test releases it (`AgentStream`). A streamed one
// comes from a local HTTP server the request is rerouted to
// (`route.continue({ url })`), so the page reads its lines as they arrive (a
// fulfilled response only arrives whole). Conversation saves go to the real
// server. `AgentWindow` is the agent's window on the canvas (⌘J).

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Locator, type Page, type Route } from "@playwright/test";

export interface AgentStatus {
  enabled: boolean;
  provider?: string;
  model?: string;
}

export const AGENT_ON: AgentStatus = {
  enabled: true,
  provider: "anthropic",
  model: "claude-sonnet-5-5",
};

// What the page asked: the request body and the page it asked about.
export interface AgentQuestion {
  pageId: string;
  messages: { role: "user" | "assistant"; text: string }[];
  selection: string[];
}

// A piece of an answer: the text the model streams, or how it ends.
type Line = { delta: string } | { done: true } | { error: { code: string; message: string } };

type Reply =
  | { kind: "lines"; lines: Line[] }
  | { kind: "status"; status: number; body: unknown; headers: Record<string, string> }
  | { kind: "stream"; stream: AgentStream };

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const QUESTION = new RegExp(`/api/projects/${UUID}/pages/(${UUID})/agent$`);
const isStatus = (url: URL) => url.pathname.endsWith("/api/agent");
const isQuestion = (url: URL) => QUESTION.test(url.pathname);

// As the API answers its SPA's origin (hono/cors).
const cors = (origin: string | undefined): Record<string, string> => ({
  "access-control-allow-origin": origin ?? "*",
  vary: "Origin",
});

const ndjson = (lines: readonly Line[]) =>
  lines.map((line) => `${JSON.stringify(line)}\n`).join("");

// An answer the test releases piece by piece: `send` streams words (a
// `{delta}` line), `done` ends it as the server does. Lines sent before the
// page's request arrives wait for it.
export class AgentStream {
  private response: ServerResponse | null = null;
  private queued: string[] = [];
  private ended = false;
  private readonly connected: Promise<void>;
  private connect: () => void = () => {};

  constructor() {
    this.connected = new Promise((resolve) => {
      this.connect = resolve;
    });
  }

  // Resolves once the page's request is being answered.
  opened(): Promise<void> {
    return this.connected;
  }

  send(text: string): void {
    this.write({ delta: text });
  }

  done(): void {
    this.write({ done: true });
    this.end();
  }

  // An error line, as the server reports a failed or cut answer.
  fail(code: string, message = code): void {
    this.write({ error: { code, message } });
    this.end();
  }

  // Called by the server with the page's request.
  attach(response: ServerResponse): void {
    this.response = response;
    for (const chunk of this.queued.splice(0)) response.write(chunk);
    if (this.ended) response.end();
    this.connect();
  }

  private write(line: Line): void {
    const chunk = `${JSON.stringify(line)}\n`;
    if (this.response) this.response.write(chunk);
    else this.queued.push(chunk);
  }

  private end(): void {
    this.ended = true;
    this.response?.end();
  }
}

export class AgentMock {
  // Every question the page asked, in order.
  readonly questions: AgentQuestion[] = [];
  private readonly replies: Reply[] = [];
  private readonly streams = new Map<string, AgentStream>();
  private readonly server: Server;
  private origin = "";
  private count = 0;

  private constructor() {
    this.server = createServer((request, response) => this.serve(request, response));
  }

  // Routes the page's agent requests to the test; before the page opens.
  static async install(page: Page, status: AgentStatus = AGENT_ON): Promise<AgentMock> {
    const mock = new AgentMock();
    await new Promise<void>((resolve) => mock.server.listen(0, "127.0.0.1", resolve));
    mock.origin = `http://127.0.0.1:${(mock.server.address() as AddressInfo).port}`;
    await page.route(isStatus, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({
            json: status,
            headers: cors(route.request().headers().origin),
          })
        : route.fallback(),
    );
    await page.route(isQuestion, (route) =>
      route.request().method() === "POST" ? mock.answer(route) : route.fallback(),
    );
    return mock;
  }

  // The next question gets this whole answer (the model's text in pieces of
  // a few dozen characters, then `{done}`).
  reply(text: string): void {
    const pieces = text.match(/[\s\S]{1,40}/g) ?? [];
    this.replies.push({
      kind: "lines",
      lines: [...pieces.map((delta) => ({ delta })), { done: true }],
    });
  }

  // The next question is refused: `status` with the API's error body.
  refuse(
    status: number,
    error: { code: string; message: string; details?: Record<string, unknown> },
    headers: Record<string, string> = {},
  ): void {
    this.replies.push({ kind: "status", status, body: { error }, headers });
  }

  // The next question's answer, released by the test.
  stream(): AgentStream {
    const stream = new AgentStream();
    this.replies.push({ kind: "stream", stream });
    return stream;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private async answer(route: Route): Promise<void> {
    const request = route.request();
    const pageId = QUESTION.exec(new URL(request.url()).pathname)?.[1] ?? "";
    const headers = cors(request.headers().origin);
    const reply = this.replies.shift();
    if (!reply) {
      await route.fulfill({
        status: 500,
        headers,
        json: { error: { code: "internal", message: "no reply queued" } },
      });
      throw new Error(`The agent was asked more than the test expected: ${request.url()}`);
    }
    if (reply.kind === "stream") {
      // The body is read where it arrives.
      const id = String(++this.count);
      this.streams.set(id, reply.stream);
      await route.continue({ url: `${this.origin}/stream/${id}?page=${pageId}` });
      return;
    }
    this.record(pageId, request.postData() ?? "");
    if (reply.kind === "status") {
      await route.fulfill({
        status: reply.status,
        headers: { ...headers, ...reply.headers },
        json: reply.body,
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...headers, "cache-control": "no-store" },
      contentType: "application/x-ndjson; charset=utf-8",
      body: ndjson(reply.lines),
    });
  }

  private serve(request: IncomingMessage, response: ServerResponse): void {
    const url = new URL(request.url ?? "/", this.origin);
    const stream = this.streams.get(url.pathname.split("/").at(-1) ?? "");
    const headers = cors(request.headers.origin);
    if (request.method === "OPTIONS" || !stream) {
      response.writeHead(stream ? 204 : 404, {
        ...headers,
        "access-control-allow-methods": "POST",
        "access-control-allow-headers": "Authorization,Content-Type",
      });
      response.end();
      return;
    }
    const body: Buffer[] = [];
    request.on("data", (chunk: Buffer) => body.push(chunk));
    request.on("end", () => {
      this.record(url.searchParams.get("page") ?? "", Buffer.concat(body).toString("utf8"));
      response.writeHead(200, {
        ...headers,
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "no-store",
      });
      response.flushHeaders();
      stream.attach(response);
    });
  }

  private record(pageId: string, body: string): void {
    const { messages = [], selection = [] } = (body ? JSON.parse(body) : {}) as Partial<
      Omit<AgentQuestion, "pageId">
    >;
    this.questions.push({ pageId, messages, selection });
  }
}

// An answer the way the agent writes one (server/agent/prompt.ts): a plan,
// blocks of edits by step, then words.
export function agentAnswer({
  title,
  plan = [],
  blocks = [],
  words = "",
}: {
  // The conversation's name (a first answer's <title>).
  title?: string;
  plan?: string[];
  blocks?: unknown[][];
  words?: string;
}): string {
  return [
    ...(title ? [`<title>${title}</title>`] : []),
    ...(plan.length > 0 ? [`<plan>\n${plan.map((step) => `- ${step}`).join("\n")}\n</plan>`] : []),
    ...blocks.map((block, index) => editsBlock(index + 1, block)),
    words,
  ]
    .filter(Boolean)
    .join("\n");
}

// One block of edits for plan step `step`.
export function editsBlock(step: number, edits: unknown[]): string {
  return `<edits step="${step}">\n${JSON.stringify(edits)}\n</edits>`;
}

// The agent's floating window on the canvas.
export class AgentWindow {
  readonly page: Page;
  // The window («Агент»).
  readonly window: Locator;
  // The question field.
  readonly composer: Locator;
  // Folded: the round button in the canvas' corner.
  readonly bubble: Locator;

  constructor(page: Page) {
    this.page = page;
    this.window = page.getByRole("complementary", { name: "Агент", exact: true });
    this.composer = this.window.getByRole("textbox", { name: "Сообщение агенту" });
    this.bubble = page.getByRole("button", { name: "Открыть чат агента" });
  }

  // ⌘J, once the canvas knows the agent is on (its bubble shows).
  async open(): Promise<void> {
    await expect(this.bubble).toBeVisible();
    await this.page.keyboard.press("ControlOrMeta+KeyJ");
    await expect(this.window).toBeVisible();
  }

  // Types a question and sends it with Enter.
  async ask(text: string): Promise<void> {
    await this.composer.fill(text);
    await this.composer.press("Enter");
    await expect(this.composer).toHaveValue("");
  }

  // A button in the window (the result card's «Откатить всё», …).
  button(name: string): Locator {
    return this.window.getByRole("button", { name, exact: true });
  }

  // Text in the window: a whole string, or a pattern.
  text(text: string | RegExp): Locator {
    return this.window.getByText(text, { exact: typeof text === "string" });
  }
}
