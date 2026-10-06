import type { z } from "zod";

// Thrown for malformed client input; the API maps it to 400 `validation`.
export class ValidationError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = "ValidationError";
    this.field = field;
  }
}

// Parses client input with a shared zod schema (shared/schemas.ts). The first
// issue becomes the API's validation error: `field` is the dotted path
// ("name", "ids.1"), or "body" when the body as a whole is wrong.
export function parseInput<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) {
    return result.data;
  }
  const issue = result.error.issues[0];
  const field = issue && issue.path.length > 0 ? issue.path.join(".") : "body";
  throw new ValidationError(field, issue?.message ?? "invalid input");
}
