import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient, localizeApiError } from "./client";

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

  it("uploads a file as the raw body with its type", async () => {
    const { api, call } = setup([respond(201, { id: "a1" })]);
    const file = new Blob(["<svg/>"], { type: "image/svg+xml" });
    await expect(api.upload("/projects/p1/assets?name=x.svg", file)).resolves.toEqual({ id: "a1" });
    const [, init] = call(0);
    expect(init.body).toBe(file);
    expect(init.headers).toEqual({ Authorization: "Bearer t1", "Content-Type": "image/svg+xml" });
  });

  it("returns binary responses as a blob, errors as ApiError", async () => {
    const { api } = setup([
      new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
      respond(404, { error: { code: "not_found", message: "asset not found" } }),
    ]);
    const blob = await api.getBlob("/projects/p1/assets/a1");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    await expect(api.getBlob("/projects/p1/assets/a2")).rejects.toMatchObject({
      status: 404,
      message: "Картинка не найдена.",
    });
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
          message: "Название должно содержать от 1 до 120 символов",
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

describe("localizeApiError", () => {
  it("translates known codes", () => {
    expect(localizeApiError(409, "last_owner", "x")).toBe(
      "В проекте должен остаться хотя бы один владелец.",
    );
    expect(new ApiError(403, "forbidden", "not allowed for your role").message).toBe(
      "Недостаточно прав для этого действия.",
    );
  });

  it("explains the request body limit", () => {
    expect(localizeApiError(413, "body_too_large", "request body is larger than 1 MB")).toBe(
      "Слишком большой запрос: сервер принимает не больше 1 МБ.",
    );
  });

  it("names a route's own request body limit", () => {
    expect(
      localizeApiError(413, "body_too_large", "the conversation is too large", {
        limit: 16 * 1024 * 1024,
      }),
    ).toBe("Слишком большой запрос: сервер принимает не больше 16 МБ.");
  });

  it("explains the page limit", () => {
    expect(localizeApiError(409, "page_limit", "a project can have at most 200 pages")).toBe(
      "В проекте уже 200 страниц — больше нельзя. Удалите ненужные, чтобы добавить новую.",
    );
  });

  it("explains the projects a user may own", () => {
    expect(localizeApiError(409, "project_limit", "x", { limit: 1000 })).toBe(
      "Вы уже владеете 1000 проектами — больше нельзя. Удалите ненужные или передайте их другому владельцу, чтобы создать новый.",
    );
    expect(localizeApiError(409, "project_limit", "x", { limit: 1 })).toBe(
      "Вы уже владеете 1 проектом — больше нельзя. Удалите ненужные или передайте их другому владельцу, чтобы создать новый.",
    );
    expect(localizeApiError(409, "project_limit", "x")).toBe(
      "Вы уже владеете предельным числом проектов. Удалите ненужные или передайте их другому владельцу, чтобы создать новый.",
    );
  });

  it("explains the component limit", () => {
    expect(localizeApiError(409, "component_limit", "x", { limit: 500 })).toBe(
      "В проекте уже 500 компонентов, считая удалённые (их хранят, чтобы экземпляры не сломались) — больше создать нельзя.",
    );
  });

  it("explains busy and oversized project exports", () => {
    expect(localizeApiError(429, "busy", "too many project exports at once")).toBe(
      "Сервер сейчас занят другими импортами и экспортами проектов. Попробуйте через минуту.",
    );
    expect(localizeApiError(503, "export_too_large", "x")).toBe(
      "Проект слишком большой, чтобы собрать файл целиком. Экспортируйте его по страницам или без иконок.",
    );
    expect(
      localizeApiError(409, "export_limit", "x", { limit: 256 * 1024 * 1024, bytes: 300_000_000 }),
    ).toBe(
      "Проект слишком большой, чтобы выгрузить его одним файлом: 287 МБ страниц и иконок при пределе 256 МБ. Экспортируйте его по страницам или без иконок.",
    );
    expect(localizeApiError(409, "export_limit", "x")).toBe(
      "Проект слишком большой, чтобы выгрузить его одним файлом. Экспортируйте его по страницам или без иконок.",
    );
  });

  it("names what was not found", () => {
    expect(localizeApiError(404, "not_found", "page not found")).toBe("Страница не найдена.");
    expect(localizeApiError(404, "not_found", "route not found")).toBe("Не найдено.");
  });

  it("keeps validation messages and unknown codes as sent, and the raw message", () => {
    expect(localizeApiError(400, "validation", "Введите корректный email")).toBe(
      "Введите корректный email",
    );
    expect(localizeApiError(400, "bad_request", "odd")).toBe("odd");
    expect(new ApiError(409, "last_page", "raw").serverMessage).toBe("raw");
  });

  it("says which of the agent's limits was hit and when to ask again", () => {
    expect(localizeApiError(429, "agent_rate_limited", "x", { retryAfter: 42, limit: 10 })).toBe(
      "Слишком много вопросов агенту: не больше 10 в минуту. Спросите снова через 42 с.",
    );
    expect(localizeApiError(429, "agent_busy", "x", { retryAfter: 5, limit: 2 })).toBe(
      "Агент уже отвечает вам: не больше 2 ответов сразу. Дождитесь ответа или остановите его.",
    );
    expect(localizeApiError(429, "agent_busy", "x", { limit: 1 })).toBe(
      "Агент уже отвечает вам: не больше 1 ответа сразу. Дождитесь ответа или остановите его.",
    );
    expect(
      localizeApiError(429, "agent_budget_exhausted", "x", { retryAfter: 5 * 3600 + 60 }),
    ).toBe("Агент израсходовал дневной лимит этого проекта. Он обновится через 6 ч.");
    expect(localizeApiError(429, "agent_budget_exhausted", "x", { retryAfter: 600 })).toBe(
      "Агент израсходовал дневной лимит этого проекта. Он обновится через 10 мин.",
    );
    expect(
      localizeApiError(429, "agent_user_budget_exhausted", "x", { retryAfter: 2 * 3600 }),
    ).toBe("Вы израсходовали свой дневной лимит агента во всех проектах. Он обновится через 2 ч.");
    expect(localizeApiError(429, "agent_total_budget_exhausted", "x", { retryAfter: 60 })).toBe(
      "Агент израсходовал общий дневной лимит — на сегодня он закончился у всех. Лимит обновится через 1 мин.",
    );
    expect(
      localizeApiError(413, "agent_request_too_large", "x", { limit: 100_000, tokens: 120_000 }),
    ).toBe(
      "Вопрос с файлами и картинками больше, чем агенту можно потратить за день. Уберите часть вложений или начните новый диалог.",
    );
    // Without details: no numbers.
    expect(localizeApiError(429, "agent_rate_limited", "x")).toBe(
      "Слишком много вопросов агенту. Спросите снова через минуту.",
    );
  });

  it("reads the error's details from the response", async () => {
    const { api } = setup([
      respond(429, {
        error: {
          code: "agent_rate_limited",
          message: "too many",
          details: { retryAfter: 42, limit: 10 },
        },
      }),
    ]);
    await expect(api.post("/projects/p/pages/x/agent", {})).rejects.toMatchObject({
      status: 429,
      code: "agent_rate_limited",
      details: { retryAfter: 42, limit: 10 },
      message: "Слишком много вопросов агенту: не больше 10 в минуту. Спросите снова через 42 с.",
    });
  });
});
