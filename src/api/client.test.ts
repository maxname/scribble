import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "./client";

function respond(status: number, body?: unknown, raw?: string) {
  return new Response(raw ?? (body === undefined ? null : JSON.stringify(body)), { status });
}

function setup(responses: Response[], options: { token?: string; refreshed?: string } = {}) {
  const fetch = vi.fn(async (..._args: unknown[]) => responses.shift() ?? respond(500));
  const refreshToken = vi.fn(async () => options.refreshed);
  const api = createApiClient({
    baseUrl: "http://api.test",
    getToken: () => options.token ?? "t1",
    refreshToken,
    fetch: fetch as unknown as typeof globalThis.fetch,
  });
  const call = (index: number) => fetch.mock.calls[index] as [string, RequestInit];
  return { api, fetch, refreshToken, call };
}

describe("createApiClient", () => {
  it("sends the bearer token and JSON body, and parses JSON", async () => {
    const { api, call } = setup([respond(201, { id: "p1" })]);

    await expect(api.post("/projects", { name: "Board" })).resolves.toEqual({ id: "p1" });

    const [url, init] = call(0);
    expect(url).toBe("http://api.test/api/projects");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Authorization: "Bearer t1",
      "Content-Type": "application/json",
    });
    expect(init.body).toBe(JSON.stringify({ name: "Board" }));
  });

  it("omits the body and content type for reads", async () => {
    const { api, call } = setup([respond(200, [])]);
    await api.get("/projects");
    expect(call(0)[1].body).toBeUndefined();
    expect(call(0)[1].headers).toEqual({ Authorization: "Bearer t1" });
  });

  it("returns undefined for 204", async () => {
    const { api } = setup([respond(204)]);
    await expect(api.delete("/projects/p1")).resolves.toBeUndefined();
  });

  it("throws ApiError with the server's code and field", async () => {
    const { api } = setup([
      respond(400, {
        error: {
          code: "validation",
          message: "name must be 1-120 characters",
          details: { field: "name" },
        },
      }),
    ]);
    const error = await api.post("/projects", { name: "" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: "validation", field: "name" });
  });

  it("copes with non-JSON error bodies", async () => {
    const { api } = setup([respond(502, undefined, "<html>Bad Gateway</html>")]);
    await expect(api.get("/projects")).rejects.toMatchObject({ status: 502, code: "http_error" });
  });

  it("refreshes the token once on 401 and retries", async () => {
    const { api, call, refreshToken } = setup([respond(401), respond(200, { ok: true })], {
      refreshed: "t2",
    });
    await expect(api.get("/me")).resolves.toEqual({ ok: true });
    expect(refreshToken).toHaveBeenCalledOnce();
    expect(call(1)[1].headers).toEqual({ Authorization: "Bearer t2" });
  });

  it("gives up when the refresh yields no token", async () => {
    const { api, fetch } = setup([
      respond(401, { error: { code: "unauthorized", message: "no" } }),
    ]);
    await expect(api.get("/me")).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    expect(fetch).toHaveBeenCalledOnce();
  });
});
