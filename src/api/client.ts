// A failed API call. `code` is the server's error code (e.g. "not_found",
// "last_owner"); `field` names the invalid input for validation errors.
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field?: string;

  constructor(status: number, code: string, message: string, field?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getToken(): string | undefined;
  // Called once when a request gets 401 (e.g. the access token just expired).
  refreshToken?(): Promise<string | undefined>;
  fetch?: typeof fetch;
}

export type ApiClient = ReturnType<typeof createApiClient>;

interface ErrorPayload {
  error?: { code?: string; message?: string; details?: { field?: string } };
}

export function createApiClient({
  baseUrl,
  getToken,
  refreshToken,
  fetch: fetchImpl = globalThis.fetch,
}: ApiClientOptions) {
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const send = (token: string | undefined) =>
      fetchImpl(`${baseUrl}/api${path}`, {
        method,
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(body !== undefined && { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    let response = await send(getToken());
    if (response.status === 401 && refreshToken) {
      const token = await refreshToken();
      if (token) {
        response = await send(token);
      }
    }

    if (response.status === 204) {
      return undefined as T;
    }
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Non-JSON body (proxy error page etc.); handled below.
    }
    if (!response.ok) {
      const error = (data as ErrorPayload | null)?.error;
      throw new ApiError(
        response.status,
        error?.code ?? "http_error",
        error?.message ?? `request failed with status ${response.status}`,
        error?.details?.field,
      );
    }
    return data as T;
  }

  return {
    get: <T>(path: string) => request<T>("GET", path),
    post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
    patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
    put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
    delete: (path: string) => request<void>("DELETE", path),
  };
}
