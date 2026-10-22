import type { StoreErrorCode } from "../db/errors.ts";

export interface ErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

// An error that maps directly to an HTTP response.
export class HttpError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: HttpError["status"],
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const unauthorized = (message = "authentication required") =>
  new HttpError(401, "unauthorized", message);

export const forbidden = (message = "not allowed for your role") =>
  new HttpError(403, "forbidden", message);

export const notFound = (what: string) => new HttpError(404, "not_found", `${what} not found`);

export const STORE_ERROR_STATUS: Record<StoreErrorCode, HttpError["status"]> = {
  not_found: 404,
  not_member: 404,
  already_member: 409,
  last_owner: 409,
  last_page: 409,
  page_limit: 409,
  order_mismatch: 409,
  email_taken: 409,
  preset_limit: 409,
  color_limit: 409,
  bad_file: 400,
  asset_limit: 409,
  component_limit: 409,
  project_limit: 409,
  unpacked_too_large: 413,
};
