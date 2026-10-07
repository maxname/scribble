import { describe, expect, it } from "vitest";
import { nameBodySchema, reorderPagesSchema } from "../../shared/schemas.ts";
import { parseInput, ValidationError } from "./validate.ts";

function errorOf(fn: () => unknown): ValidationError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ValidationError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected a ValidationError");
}

describe("parseInput", () => {
  it("returns the parsed (trimmed, transformed) value", () => {
    expect(parseInput(nameBodySchema, { name: "  Board " })).toEqual({ name: "Board" });
  });

  it("reports the failing field and the schema's message", () => {
    const error = errorOf(() => parseInput(nameBodySchema, { name: "" }));
    expect(error.field).toBe("name");
    expect(error.message).toBe("Название должно содержать от 1 до 120 символов");
  });

  it.each([null, "x", 1, []])("reports %j as a wrong body", (body) => {
    expect(errorOf(() => parseInput(nameBodySchema, body)).field).toBe("body");
  });

  it("uses dotted paths for nested elements", () => {
    const error = errorOf(() =>
      parseInput(reorderPagesSchema, { ids: ["3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b", "nope"] }),
    );
    expect(error.field).toBe("ids.1");
  });
});
