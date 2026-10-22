import type { ImageSize } from "../../shared/image-size.ts";
import type { AgentProvider } from "../config.ts";

// The most input tokens a request to the agent's vendor may be billed — an
// upper bound, not an estimate: it is reserved of the day's budgets before
// the vendor is asked (agent/limits.ts), so the budgets hold as long as the
// bound does. The answer's tokens are capped by the vendor (MAX_OUTPUT_TOKENS
// in agent/llm.ts) and reserved on top.
//
// Text: no more tokens than UTF-8 bytes. Both vendors' tokenizers are
// byte-level BPEs (OpenAI's o200k/cl100k are; Anthropic's is not published —
// this assumes the same property): every token stands for at least one byte
// of the text, so the bytes bound the tokens whatever the language — Russian
// takes 2 bytes a letter, emoji 4. A tokenizer that normalizes the text first
// (NFKC, as Anthropic's published older one did) may lengthen it ("ﷺ" becomes
// 18 letters), so a text counts as the longer of itself and its NFKC form.
//
// Pictures: by the vendor's documented formula for the size they have (read
// from their headers, ≤ MAX_AGENT_IMAGE_SIDE on the long side — checked in
// routes/agent.ts, as the browser scales them, `fitImage`). Vendors only ever
// scale pictures down, which only lowers what they cost.
//
// Framing: each vendor wraps messages and pictures in a few tokens of its own
// (OpenAI documents 3 a message and 3 for the reply); allowed for generously.
//
// If the vendor ever reports more than this bound (a tokenizer or a formula
// that breaks these assumptions), the request is charged what was reported
// all the same and a warning is logged (routes/agent.ts).

export interface Vendor {
  provider: AgentProvider;
  model: string;
}

export interface BoundMessage {
  text: string;
  images?: readonly ImageSize[];
}

// Tokens the vendor adds round each message and picture, and round the whole
// request (its system prompt's frame, the reply's start).
export const MESSAGE_OVERHEAD = 16;
export const REQUEST_OVERHEAD = 1000;

const utf8 = (text: string) => Buffer.byteLength(text, "utf8");

// The most tokens a text may take.
export const textTokens = (text: string) => Math.max(utf8(text), utf8(text.normalize("NFKC")));

// Anthropic: 28 × 28-pixel patches, one token each — ⌈w/28⌉ × ⌈h/28⌉ — on
// every model (bigger pictures are scaled down to the model's tier first:
// 1568 or 4784 tokens at most), platform.claude.com/docs/en/build-with-claude/vision.
const anthropicImage = ({ width, height }: ImageSize) =>
  Math.ceil(width / 28) * Math.ceil(height / 28);

// OpenAI, by model (developers.openai.com/api/docs/guides/images-vision):
// either 32 × 32-pixel patches times the model's multiplier (scaled down
// past a cap, never up), or a base plus 512-pixel tiles of the picture
// fitted in 2048 × 2048 with its short side at most 768 (never enlarged).
type OpenAiRate = { patch: number } | { base: number; tile: number };

const OPENAI_RATES: [RegExp, OpenAiRate][] = [
  [/^gpt-4o-mini$/, { base: 2833, tile: 5667 }],
  [/^(gpt-4o|gpt-4\.1)$/, { base: 85, tile: 170 }],
  [/^(gpt-5|gpt-5\.1)$/, { base: 70, tile: 140 }],
  [/^(o1|o1-pro|o3)$/, { base: 75, tile: 150 }],
  [
    /^(gpt-6-astra|gpt-5\.6-(sol|terra|luna)|gpt-5\.5|gpt-5\.4(-mini|-nano)?|gpt-5\.2|gpt-5-mini)$/,
    { patch: 1.2 },
  ],
  [/^gpt-5-nano$/, { patch: 1.5 }],
  [/^gpt-4\.1-mini$/, { patch: 1.62 }],
  [/^o4-mini$/, { patch: 1.72 }],
  [/^gpt-4\.1-nano$/, { patch: 2.46 }],
];

// The documented models' names; snapshots ("gpt-4o-2024-08-06") and a
// gateway's prefix ("openai/gpt-4o") are the same model.
const openAiFamily = (model: string) =>
  (model.trim().toLowerCase().split("/").at(-1) ?? "").replace(/-\d{4}-\d{2}-\d{2}$/, "");

function openAiTiles({ width, height }: ImageSize) {
  // Rounded up wherever the vendor's rounding is not said: more tiles, never fewer.
  const fit = Math.min(1, 2048 / Math.max(width, height));
  let w = Math.ceil(width * fit);
  let h = Math.ceil(height * fit);
  const short = Math.min(w, h);
  if (short > 768) {
    w = Math.ceil((w * 768) / short);
    h = Math.ceil((h * 768) / short);
  }
  return Math.ceil(w / 512) * Math.ceil(h / 512);
}

const openAiPatches = ({ width, height }: ImageSize) =>
  Math.ceil(width / 32) * Math.ceil(height / 32);

const byRate = (rate: OpenAiRate, image: ImageSize) =>
  "patch" in rate
    ? Math.ceil(openAiPatches(image) * rate.patch)
    : rate.base + rate.tile * openAiTiles(image);

// A model not in the table (a newer one, a gateway's own name) may cost what
// the most expensive documented one does.
function openAiImage(model: string, image: ImageSize) {
  const family = openAiFamily(model);
  const known = OPENAI_RATES.find(([pattern]) => pattern.test(family));
  if (known) return byRate(known[1], image);
  return Math.max(...OPENAI_RATES.map(([, rate]) => byRate(rate, image)));
}

// The most tokens a picture may take.
export const imageTokens = (vendor: Vendor, image: ImageSize) =>
  (vendor.provider === "anthropic" ? anthropicImage(image) : openAiImage(vendor.model, image)) +
  MESSAGE_OVERHEAD;

// The most input tokens a request may take: its system prompt, its messages
// (the attached files are in their text) and their pictures.
export function inputBound(vendor: Vendor, system: string, messages: readonly BoundMessage[]) {
  let tokens = REQUEST_OVERHEAD + textTokens(system);
  for (const message of messages) {
    tokens += MESSAGE_OVERHEAD + textTokens(message.text);
    for (const image of message.images ?? []) tokens += imageTokens(vendor, image);
  }
  return tokens;
}
