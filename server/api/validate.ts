import { isUuid } from "../documents.ts";
import { isRole, type Role } from "../permissions.ts";

// Thrown for malformed client input; the API maps it to 400 `validation`.
export class ValidationError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = "ValidationError";
    this.field = field;
  }
}

const NAME_MAX = 120;
const EMAIL_MAX = 254;
const ID_LIST_MAX = 1000;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

export function readObject(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ValidationError("body", "request body must be a JSON object");
  }
  return body as Record<string, unknown>;
}

// Project/page/component names. Length is counted in code points to match
// Postgres `char_length` (the DB check constraint).
export function parseName(value: unknown, field = "name"): string {
  if (typeof value !== "string") {
    throw new ValidationError(field, `${field} must be a string`);
  }
  const name = value.trim();
  const length = [...name].length;
  if (length === 0 || length > NAME_MAX) {
    throw new ValidationError(field, `${field} must be 1-${NAME_MAX} characters`);
  }
  return name;
}

export function parseRole(value: unknown, field = "role"): Role {
  if (!isRole(value)) {
    throw new ValidationError(field, `${field} must be one of owner, editor, viewer`);
  }
  return value;
}

export function parseEmail(value: unknown, field = "email"): string {
  if (typeof value !== "string") {
    throw new ValidationError(field, `${field} must be a string`);
  }
  const email = value.trim();
  if (email.length > EMAIL_MAX || !EMAIL.test(email)) {
    throw new ValidationError(field, `${field} must be a valid email address`);
  }
  return email;
}

// Ids arrive in path params and bodies; normalize to the canonical lowercase form.
export function parseUuid(value: unknown, field = "id"): string {
  const id = typeof value === "string" ? value.toLowerCase() : "";
  if (!isUuid(id)) {
    throw new ValidationError(field, `${field} must be a uuid`);
  }
  return id;
}

export function parseIdList(value: unknown, field = "ids"): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > ID_LIST_MAX) {
    throw new ValidationError(field, `${field} must be a non-empty array of uuids`);
  }
  const ids = value.map((item, index) => parseUuid(item, `${field}[${index}]`));
  if (new Set(ids).size !== ids.length) {
    throw new ValidationError(field, `${field} must not contain duplicates`);
  }
  return ids;
}
