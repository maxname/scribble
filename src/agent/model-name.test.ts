import { describe, expect, it } from "vitest";
import { modelName } from "./model-name";

describe("modelName", () => {
  it("names the vendors' models as they do", () => {
    expect(modelName("claude-sonnet-5-5")).toBe("Claude Sonnet 5.5");
    expect(modelName("claude-opus-5")).toBe("Claude Opus 5");
    expect(modelName("claude-haiku-4-5-20251001")).toBe("Claude Haiku 4.5");
    expect(modelName("gpt-5")).toBe("GPT-5");
    expect(modelName("gpt-4o-mini")).toBe("GPT-4o mini");
  });

  it("keeps other names (a gateway's) as they are", () => {
    expect(modelName("corp/llm-large")).toBe("corp/llm-large");
    expect(modelName(undefined)).toBe("");
  });
});
