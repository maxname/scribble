export type StoreErrorCode =
  | "not_found"
  | "already_member"
  | "not_member"
  | "last_owner"
  | "last_page"
  | "page_limit"
  | "order_mismatch"
  | "email_taken"
  | "preset_limit"
  | "color_limit"
  | "bad_file"
  | "asset_limit"
  | "component_limit"
  | "project_limit"
  | "unpacked_too_large";

// Expected domain failures raised by the stores; the API maps codes to HTTP
// statuses (and passes `details` on, e.g. the limit hit).
export class StoreError extends Error {
  readonly code: StoreErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: StoreErrorCode, message: string = code, details?: Record<string, unknown>) {
    super(message);
    this.name = "StoreError";
    this.code = code;
    this.details = details;
  }
}

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const { code, constraint: violated } = error as { code?: unknown; constraint?: unknown };
  return code === "23505" && (constraint === undefined || violated === constraint);
}
