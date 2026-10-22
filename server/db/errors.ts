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
  | "unpacked_too_large";

// Expected domain failures raised by the stores; the API maps codes to HTTP statuses.
export class StoreError extends Error {
  readonly code: StoreErrorCode;

  constructor(code: StoreErrorCode, message: string = code) {
    super(message);
    this.name = "StoreError";
    this.code = code;
  }
}

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const { code, constraint: violated } = error as { code?: unknown; constraint?: unknown };
  return code === "23505" && (constraint === undefined || violated === constraint);
}
