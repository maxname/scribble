import { describe, expect, it } from "vitest";
import type { AgentConfig } from "../config.ts";
import {
  anthropicContent,
  type ChatUsage,
  createChatStream,
  LlmError,
  openaiContent,
  sseData,
} from "./llm.ts";

const body = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });

async function collect(stream: AsyncIterable<string>) {
  const out: string[] = [];
  for await (const item of stream) out.push(item);
  return out;
}

const config = (provider: AgentConfig["provider"]): AgentConfig => ({
  provider,
  apiKey: "key",
  model: "m",
  baseUrl: "https://llm.test",
  limits: {
    perMinute: 0,
    maxConcurrent: 0,
    dailyTokensPerProject: 0,
    dailyTokensPerUser: 0,
    dailyTokensTotal: 0,
  },
});

describe("sseData", () => {
  it("joins events split across chunks", async () => {
    expect(
      await collect(sseData(body('event: x\ndata: {"a"', ":1}\n\ndata: two\r\n\r\n"))),
    ).toEqual(['{"a":1}', "two"]);
  });
});

describe("createChatStream", () => {
  it("speaks the Anthropic Messages API", async () => {
    let sent: { url: string; init: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(
        body(
          'data: {"type":"message_start"}\n\n',
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"При"}}\n\n',
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"вет"}}\n\n',
          'data: {"type":"message_stop"}\n\n',
        ),
      );
    }) as unknown as typeof fetch;
    const chat = createChatStream(config("anthropic"), fetchImpl);
    expect(await collect(chat({ system: "S", messages: [{ role: "user", text: "Q" }] }))).toEqual([
      "При",
      "вет",
    ]);
    expect(sent?.url).toBe("https://llm.test/v1/messages");
    expect((sent?.init.headers as Record<string, string> | undefined)?.["x-api-key"]).toBe("key");
    expect(JSON.parse(String(sent?.init.body))).toMatchObject({
      model: "m",
      system: [{ type: "text", text: "S", cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: "Q" }],
      stream: true,
    });
  });

  it("speaks the OpenAI Chat Completions API", async () => {
    let sent: { url: string; init: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(
        body(
          'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"Да"}}]}\n\n',
          "data: [DONE]\n\n",
        ),
      );
    }) as unknown as typeof fetch;
    const chat = createChatStream(config("openai"), fetchImpl);
    expect(await collect(chat({ system: "S", messages: [{ role: "user", text: "Q" }] }))).toEqual([
      "Да",
    ]);
    expect(sent?.url).toBe("https://llm.test/chat/completions");
    expect(JSON.parse(String(sent?.init.body)).messages).toEqual([
      { role: "system", content: "S" },
      { role: "user", content: "Q" },
    ]);
  });

  it("caps the answer's length with both vendors", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(
        body(
          url.endsWith("/v1/messages") ? 'data: {"type":"message_stop"}\n\n' : "data: [DONE]\n\n",
        ),
      );
    }) as unknown as typeof fetch;
    const request = { system: "S", messages: [{ role: "user" as const, text: "Q" }] };
    await collect(createChatStream(config("openai"), fetchImpl)(request));
    await collect(createChatStream(config("anthropic"), fetchImpl)(request));
    // Chat Completions: max_completion_tokens (max_tokens is deprecated and
    // refused by reasoning models such as gpt-5), with the usage streamed.
    expect(bodies[0]).toMatchObject({
      max_completion_tokens: 12_000,
      stream_options: { include_usage: true },
    });
    expect(bodies[0]).not.toHaveProperty("max_tokens");
    expect(bodies[1]).toMatchObject({ max_tokens: 12_000 });
  });

  it("reports the tokens used, as each vendor streams them", async () => {
    const stream = (provider: AgentConfig["provider"], ...events: string[]) => {
      const fetchImpl = (async () => new Response(body(...events))) as unknown as typeof fetch;
      const reports: ChatUsage[] = [];
      const chat = createChatStream(config(provider), fetchImpl);
      return collect(
        chat({
          system: "S",
          messages: [{ role: "user", text: "Q" }],
          onUsage: (usage) => reports.push(usage),
        }),
      ).then(() => reports.at(-1));
    };
    // Anthropic: input (with the cached system prompt) when the message
    // starts, output (so far) with each message_delta, final when it stops.
    expect(
      await stream(
        "anthropic",
        'data: {"type":"message_start","message":{"usage":{"input_tokens":1200,"cache_creation_input_tokens":300,"cache_read_input_tokens":500,"output_tokens":1}}}\n\n',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Да"}}\n\n',
        'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":42}}\n\n',
        'data: {"type":"message_stop"}\n\n',
      ),
    ).toEqual({ input: 2000, output: 42, final: true });
    // OpenAI: a last chunk without choices, final with [DONE].
    expect(
      await stream(
        "openai",
        'data: {"choices":[{"delta":{"content":"Да"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":900,"completion_tokens":30,"total_tokens":930}}\n\n',
        "data: [DONE]\n\n",
      ),
    ).toEqual({ input: 900, output: 30, final: true });
    // Cut short: what was reported so far, not final (the output of 1 sent
    // at the start is not what the answer was billed).
    expect(
      await stream(
        "anthropic",
        'data: {"type":"message_start","message":{"usage":{"input_tokens":10,"output_tokens":1}}}\n\n',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Да"}}\n\n',
      ),
    ).toEqual({ input: 10, output: 1 });
    expect(
      await stream(
        "openai",
        'data: {"choices":[{"delta":{"content":"Да"}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":900,"completion_tokens":30}}\n\n',
      ),
    ).toEqual({ input: 900, output: 30 });
    expect(await stream("openai", 'data: {"choices":[{"delta":{"content":"Да"}}]}\n\n')).toBe(
      undefined,
    );
    // Ended without saying what it used: final, but nothing known.
    expect(await stream("openai", "data: [DONE]\n\n")).toEqual({ final: true });
  });

  it("turns a refusal into an LlmError with the vendor's message", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { message: "bad key" } }), {
        status: 401,
      })) as unknown as typeof fetch;
    const chat = createChatStream(config("openai"), fetchImpl);
    await expect(collect(chat({ system: "", messages: [] }))).rejects.toEqual(
      new LlmError(401, "bad key"),
    );
  });
});

describe("pictures", () => {
  const message = {
    role: "user" as const,
    text: "Что на скриншоте?",
    images: [{ mime: "image/png", data: "iVBORw0K" }],
  };

  it("puts them before the text for Anthropic and after it for OpenAI", () => {
    expect(anthropicContent(message)).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0K" } },
      { type: "text", text: "Что на скриншоте?" },
    ]);
    expect(openaiContent(message)).toEqual([
      { type: "text", text: "Что на скриншоте?" },
      { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0K" } },
    ]);
    expect(anthropicContent({ role: "user", text: "x" })).toBe("x");
  });

  it("sends them in the request body", async () => {
    let sent: { messages: { content: unknown }[] } | undefined;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return new Response(body('data: {"type":"message_stop"}\n\n'));
    }) as unknown as typeof fetch;
    await collect(
      createChatStream(config("anthropic"), fetchImpl)({ system: "s", messages: [message] }),
    );
    expect(sent?.messages[0]?.content).toEqual(anthropicContent(message));
  });
});
