import type { AgentConfig } from "../config.ts";

// Streams a chat answer from the configured vendor, text piece by piece.
// Plain fetch + server-sent events: both APIs are small enough not to need
// their SDKs.

export interface ChatImage {
  mime: string;
  // base64
  data: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  // Pictures attached to a user message.
  images?: readonly ChatImage[];
}

// A message in each vendor's format: plain text, or the pictures then the text.
export function anthropicContent({ text, images = [] }: ChatMessage) {
  return images.length === 0
    ? text
    : [
        ...images.map((image) => ({
          type: "image",
          source: { type: "base64", media_type: image.mime, data: image.data },
        })),
        { type: "text", text },
      ];
}

export function openaiContent({ text, images = [] }: ChatMessage) {
  return images.length === 0
    ? text
    : [
        { type: "text", text },
        ...images.map((image) => ({
          type: "image_url",
          image_url: { url: `data:${image.mime};base64,${image.data}` },
        })),
      ];
}

export interface ChatRequest {
  system: string;
  messages: readonly ChatMessage[];
  signal?: AbortSignal;
}

export type ChatStream = (request: ChatRequest) => AsyncIterable<string>;

// The vendor refused or failed; `message` is the vendor's own words.
export class LlmError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "LlmError";
    this.status = status;
  }
}

// Room for a proposal of a hundred-odd edits after the words.
const MAX_TOKENS = 12_000;

// The `data:` payloads of an event stream, as they arrive.
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffered += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const events = buffered.split(/\r?\n\r?\n/);
    buffered = done ? "" : (events.pop() ?? "");
    for (const event of events) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n");
      if (data) yield data;
    }
    if (done) return;
  }
}

async function failure(response: Response): Promise<LlmError> {
  const text = await response.text().catch(() => "");
  let message = text.slice(0, 500) || response.statusText;
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } | string };
    const error = parsed.error;
    message = (typeof error === "string" ? error : error?.message) ?? message;
  } catch {
    // Not JSON (a proxy's page): keep the start of the text.
  }
  return new LlmError(response.status, message);
}

function anthropic(config: AgentConfig, fetchImpl: typeof fetch): ChatStream {
  return async function* ({ system, messages, signal }) {
    const response = await fetchImpl(`${config.baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": config.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: MAX_TOKENS,
        // The page description repeats on every turn of a conversation: cached.
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        messages: messages.map((message) => ({
          role: message.role,
          content: anthropicContent(message),
        })),
        stream: true,
      }),
      signal,
    });
    if (!response.ok || !response.body) throw await failure(response);
    for await (const data of sseData(response.body)) {
      const event = JSON.parse(data) as {
        type?: string;
        delta?: { type?: string; text?: string };
        error?: { message?: string };
      };
      if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
        if (event.delta.text) yield event.delta.text;
      } else if (event.type === "error") {
        throw new LlmError(502, event.error?.message ?? "stream error");
      } else if (event.type === "message_stop") {
        return;
      }
    }
  };
}

function openai(config: AgentConfig, fetchImpl: typeof fetch): ChatStream {
  return async function* ({ system, messages, signal }) {
    const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: system },
          ...messages.map((message) => ({ role: message.role, content: openaiContent(message) })),
        ],
        stream: true,
      }),
      signal,
    });
    if (!response.ok || !response.body) throw await failure(response);
    for await (const data of sseData(response.body)) {
      if (data.trim() === "[DONE]") return;
      const chunk = JSON.parse(data) as {
        choices?: { delta?: { content?: string | null } }[];
        error?: { message?: string };
      };
      if (chunk.error) throw new LlmError(502, chunk.error.message ?? "stream error");
      const text = chunk.choices?.[0]?.delta?.content;
      if (text) yield text;
    }
  };
}

export function createChatStream(
  config: AgentConfig,
  fetchImpl: typeof fetch = globalThis.fetch,
): ChatStream {
  return config.provider === "anthropic" ? anthropic(config, fetchImpl) : openai(config, fetchImpl);
}
