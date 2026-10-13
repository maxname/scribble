import { describe, expect, it } from "vitest";
import type { AgentConfig } from "../config.ts";
import { anthropicContent, createChatStream, LlmError, openaiContent, sseData } from "./llm.ts";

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
