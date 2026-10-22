import { describe, expect, it } from "vitest";
import { MAX_AGENT_IMAGE_SIDE } from "../../shared/schemas.ts";
import {
  imageTokens,
  inputBound,
  MESSAGE_OVERHEAD,
  REQUEST_OVERHEAD,
  textTokens,
  type Vendor,
} from "./cost.ts";

const claude: Vendor = { provider: "anthropic", model: "claude-sonnet-5-5" };
const gpt = (model: string): Vendor => ({ provider: "openai", model });

// The most tokens any tokenizer can make of a text whose every token stands
// for at least one byte, normalizing it first or not.
const worstTokens = (text: string) =>
  Math.max(
    new TextEncoder().encode(text).length,
    new TextEncoder().encode(text.normalize("NFKC")).length,
  );
// One token per character (code point): what a character-level tokenizer
// makes of it, after NFKC too.
const perCharacter = (text: string) =>
  Math.max([...text].length, [...text.normalize("NFKC")].length);

const texts = {
  english: "Load balancer → three API replicas, Postgres primary with a replica.",
  russian: "Балансировщик нагрузки, три реплики API, основной Postgres и реплика.",
  emoji: "🙂👍🏽👨‍👩‍👧‍👦🏳️‍🌈🇷🇺".repeat(20),
  cjk: "负载均衡器和三个副本".repeat(30),
  combining: "éàö".repeat(50),
  // NFKC lengthens these: a ligature of 18 letters, squared units, fractions.
  expanding: "ﷺ㏿⅓ﬃ".repeat(40),
  control: "\u0000​‮﻿".repeat(25),
  surrogate: "\ud800x\udfff",
};

describe("textTokens", () => {
  it("bounds any byte- or character-level tokenizer's count", () => {
    for (const [name, text] of Object.entries(texts)) {
      expect(textTokens(text), name).toBeGreaterThanOrEqual(worstTokens(text));
      expect(textTokens(text), name).toBeGreaterThanOrEqual(perCharacter(text));
    }
  });

  it("counts Cyrillic at two a letter, emoji at four, NFKC expansions in full", () => {
    expect(textTokens("abc")).toBe(3);
    expect(textTokens("Что")).toBe(6);
    expect(textTokens("🙂")).toBe(4);
    // One character, 3 bytes; its NFKC form is 18 Arabic letters (33 bytes).
    expect(textTokens("ﷺ")).toBe(new TextEncoder().encode("ﷺ".normalize("NFKC")).length);
    expect(textTokens("ﷺ")).toBeGreaterThan(30);
  });
});

describe("imageTokens", () => {
  // Sizes up to the long side the server lets through, odd ones included.
  const sizes: [number, number][] = [
    [1, 1],
    [1, MAX_AGENT_IMAGE_SIDE],
    [MAX_AGENT_IMAGE_SIDE, 1],
    [27, 29],
    [200, 200],
    [512, 513],
    [767, 769],
    [1000, 1000],
    [1092, 1092],
    [1568, 768],
    [1568, 600],
    [1568, 1176],
    [MAX_AGENT_IMAGE_SIDE, MAX_AGENT_IMAGE_SIDE],
  ];

  it("bounds Claude's patches of 28 px on every model", () => {
    // The vision docs' table: 200² → 64, 1000² → 1296, 1092² → 1521.
    expect(imageTokens(claude, { width: 200, height: 200 })).toBe(64 + MESSAGE_OVERHEAD);
    expect(imageTokens(claude, { width: 1000, height: 1000 })).toBe(1296 + MESSAGE_OVERHEAD);
    expect(imageTokens(claude, { width: 1092, height: 1092 })).toBe(1521 + MESSAGE_OVERHEAD);
    for (const [width, height] of sizes) {
      expect(imageTokens(claude, { width, height })).toBeGreaterThanOrEqual(
        Math.ceil(width / 28) * Math.ceil(height / 28),
      );
    }
    // A full-size picture stays within the high-resolution tier's cap
    // (4784), so no model scales it down below what is reserved.
    expect(
      imageTokens(claude, { width: MAX_AGENT_IMAGE_SIDE, height: MAX_AGENT_IMAGE_SIDE }),
    ).toBeLessThanOrEqual(4784 + MESSAGE_OVERHEAD);
  });

  // OpenAI's documented costs (detail high or auto), straight from the docs.
  const tiles = (width: number, height: number) => {
    let w = width;
    let h = height;
    const fit = Math.min(1, 2048 / Math.max(w, h));
    w = Math.floor(w * fit);
    h = Math.floor(h * fit);
    const short = Math.min(w, h);
    if (short > 768) {
      w = Math.floor((w * 768) / short);
      h = Math.floor((h * 768) / short);
    }
    return Math.ceil(w / 512) * Math.ceil(h / 512);
  };
  const patches = (width: number, height: number) => Math.ceil(width / 32) * Math.ceil(height / 32);

  it("bounds OpenAI's tiles and patches by model", () => {
    // The docs' examples: 1024² on gpt-4o is 4 tiles, 765 tokens.
    expect(imageTokens(gpt("gpt-4o"), { width: 1024, height: 1024 })).toBe(765 + MESSAGE_OVERHEAD);
    const tiled: [string, number, number][] = [
      ["gpt-5", 70, 140],
      ["gpt-5.1", 70, 140],
      ["gpt-4o", 85, 170],
      ["gpt-4.1-2025-04-14", 85, 170],
      ["gpt-4o-mini", 2833, 5667],
      ["o3", 75, 150],
    ];
    const patched: [string, number][] = [
      ["gpt-5.5", 1.2],
      ["gpt-5-mini", 1.2],
      ["gpt-5-nano", 1.5],
      ["gpt-4.1-mini", 1.62],
      ["o4-mini", 1.72],
      ["gpt-4.1-nano", 2.46],
    ];
    for (const [width, height] of sizes) {
      for (const [model, base, tile] of tiled) {
        expect(imageTokens(gpt(model), { width, height }), model).toBeGreaterThanOrEqual(
          base + tile * tiles(width, height),
        );
      }
      for (const [model, multiplier] of patched) {
        expect(imageTokens(gpt(model), { width, height }), model).toBeGreaterThanOrEqual(
          Math.ceil(patches(width, height) * multiplier),
        );
      }
    }
  });

  it("takes a model it does not know for the most expensive documented one", () => {
    const size = { width: 1568, height: 768 };
    const unknown = imageTokens(gpt("gpt-7-preview"), size);
    // gpt-4o-mini: 8 tiles of 5667 on 2833.
    expect(unknown).toBe(2833 + 8 * 5667 + MESSAGE_OVERHEAD);
    expect(imageTokens(gpt("my-gateway/gpt-4o-mini"), size)).toBe(unknown);
    expect(imageTokens(gpt("gpt-5"), size)).toBe(70 + 8 * 140 + MESSAGE_OVERHEAD);
    // A gateway's prefix and a snapshot's date name the same model.
    expect(imageTokens(gpt("openai/gpt-5-2025-08-07"), size)).toBe(imageTokens(gpt("gpt-5"), size));
  });
});

describe("inputBound", () => {
  it("adds the instructions, every message and picture, and the vendor's framing", () => {
    const system = "Ты помощник. 🙂";
    const messages = [
      { text: texts.russian },
      { text: texts.emoji },
      { text: "Что на картинке?", images: [{ width: 1200, height: 800 }] },
    ];
    expect(inputBound(claude, system, messages)).toBe(
      REQUEST_OVERHEAD +
        textTokens(system) +
        messages.length * MESSAGE_OVERHEAD +
        messages.reduce((sum, { text }) => sum + textTokens(text), 0) +
        imageTokens(claude, { width: 1200, height: 800 }),
    );
  });

  it("is at least what a worst-case tokenizer bills, with OpenAI's framing", () => {
    // OpenAI's documented framing: 3 tokens a message (the system one too)
    // and 3 to start the reply.
    const all = Object.values(texts);
    const system = all.join("\n");
    const messages = all.map((text) => ({ text }));
    const billed =
      3 + 3 + worstTokens(system) + all.reduce((sum, text) => sum + 3 + worstTokens(text), 0);
    for (const vendor of [claude, gpt("gpt-5"), gpt("unknown")]) {
      expect(inputBound(vendor, system, messages)).toBeGreaterThan(billed);
    }
  });
});
