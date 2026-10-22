import { plural } from "@/lib/plural";

// Russian texts for the server's stable error codes. Unknown codes fall back to
// the server's (English) message; `validation` messages come from the shared
// zod schemas, which are already in Russian.
const CODE_MESSAGES: Record<string, string> = {
  unauthorized: "Сеанс истёк. Войдите снова.",
  forbidden: "Недостаточно прав для этого действия.",
  already_member: "Этот пользователь уже участник проекта.",
  not_member: "Пользователь не является участником проекта.",
  last_owner: "В проекте должен остаться хотя бы один владелец.",
  last_page: "В проекте должна остаться хотя бы одна страница.",
  page_limit: "В проекте уже 200 страниц — больше нельзя. Удалите ненужные, чтобы добавить новую.",
  order_mismatch: "Список страниц изменился. Обновите страницу и попробуйте снова.",
  email_taken: "Этот email уже используется другим аккаунтом.",
  preset_limit: "Достигнут лимит стилей в проекте.",
  color_limit: "Достигнут лимит цветов в проекте.",
  bad_file: "Файл повреждён или создан в несовместимой версии scribble.",
  asset_limit: "Достигнут лимит картинок в проекте (500).",
  // Deleted components count: they are kept so their instances still work.
  component_limit:
    "В проекте уже 500 компонентов, считая удалённые (их хранят, чтобы экземпляры не сломались) — больше создать нельзя.",
  too_large: "Файл больше 512 КБ.",
  // The server's default cap on request bodies (server/api/app.ts).
  body_too_large: "Слишком большой запрос: сервер принимает не больше 1 МБ.",
  unpacked_too_large:
    "Проект в файле слишком большой: в распакованном виде страница — до 32 МБ, всё вместе — до 256 МБ.",
  busy: "Сервер сейчас занят другими импортами и экспортами проектов. Попробуйте через минуту.",
  export_too_large:
    "Проект слишком большой, чтобы собрать файл целиком. Экспортируйте его по страницам или без иконок.",
  user_not_found:
    "Пользователь с таким email не зарегистрирован. Ему нужно хотя бы раз войти в scribble.",
  internal: "Внутренняя ошибка сервера. Попробуйте позже.",
  agent_disabled: "Агент не настроен: администратору нужно указать ключ API на сервере.",
  conversation_conflict:
    "Диалог с агентом тем временем продолжил другой участник. Откройте его заново и повторите.",
};

// not_found messages are "<what> not found" on the server.
const NOT_FOUND_MESSAGES: Record<string, string> = {
  project: "Проект не найден.",
  page: "Страница не найдена.",
  component: "Компонент не найден.",
  member: "Участник не найден.",
  preset: "Стиль не найден.",
  color: "Цвет не найден.",
  asset: "Картинка не найдена.",
};

// The agent's limits (server/agent/limits.ts): which one was hit, and when to
// ask again (`details`: retryAfter in seconds, the limit).
function agentLimitMessage(code: string, details: Record<string, unknown>): string | undefined {
  const limit = typeof details.limit === "number" && details.limit > 0 ? details.limit : 0;
  const wait = typeof details.retryAfter === "number" ? details.retryAfter : undefined;
  switch (code) {
    case "agent_rate_limited":
      return `Слишком много вопросов агенту${limit ? `: не больше ${limit} в минуту` : ""}. Спросите снова через ${wait ? `${wait} с` : "минуту"}.`;
    case "agent_busy":
      return `Агент уже отвечает вам${limit ? `: не больше ${limit} ${plural(limit, ["ответа", "ответов", "ответов"])} сразу` : ""}. Дождитесь ответа или остановите его.`;
    case "agent_budget_exhausted":
      return `Агент израсходовал дневной лимит этого проекта. Он обновится ${renewal(wait)}.`;
    case "agent_user_budget_exhausted":
      return `Вы израсходовали свой дневной лимит агента во всех проектах. Он обновится ${renewal(wait)}.`;
    case "agent_total_budget_exhausted":
      return `Агент израсходовал общий дневной лимит — на сегодня он закончился у всех. Лимит обновится ${renewal(wait)}.`;
    case "agent_request_too_large":
      return "Вопрос с файлами и картинками больше, чем агенту можно потратить за день. Уберите часть вложений или начните новый диалог.";
    default:
      return undefined;
  }
}

// When a day's budget renews (UTC midnight), from the seconds left.
const renewal = (wait: number | undefined) =>
  wait === undefined
    ? "завтра"
    : wait >= 3600
      ? `через ${Math.ceil(wait / 3600)} ч`
      : `через ${Math.max(1, Math.ceil(wait / 60))} мин`;

// What one export may read (MAX_EXPORT_MB on the server; `details`: the
// limit and what the export would read, in bytes).
function exportLimitMessage(details: Record<string, unknown>): string {
  const mb = (value: unknown) =>
    typeof value === "number" && value > 0 ? Math.ceil(value / 1024 / 1024) : 0;
  const [bytes, limit] = [mb(details.bytes), mb(details.limit)];
  const sizes = bytes && limit ? `: ${bytes} МБ страниц и иконок при пределе ${limit} МБ` : "";
  return `Проект слишком большой, чтобы выгрузить его одним файлом${sizes}. Экспортируйте его по страницам или без иконок.`;
}

// The projects a user may own (MAX_PROJECTS_PER_USER on the server).
function projectLimitMessage(details: Record<string, unknown>): string {
  const limit = typeof details.limit === "number" && details.limit > 0 ? details.limit : 0;
  const owned = limit
    ? `${limit} ${plural(limit, ["проектом", "проектами", "проектами"])} — больше нельзя`
    : "предельным числом проектов";
  return `Вы уже владеете ${owned}. Удалите ненужные или передайте их другому владельцу, чтобы создать новый.`;
}

export function localizeApiError(
  status: number,
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): string {
  const limited = agentLimitMessage(code, details);
  if (limited) {
    return limited;
  }
  if (code === "project_limit") {
    return projectLimitMessage(details);
  }
  // The default cap (1 MB) or a route's own, as the server says.
  if (code === "body_too_large" && typeof details.limit === "number") {
    const megabytes = Math.round((details.limit / 1024 / 1024) * 10) / 10;
    return `Слишком большой запрос: сервер принимает не больше ${megabytes} МБ.`;
  }
  if (code === "export_limit") {
    return exportLimitMessage(details);
  }
  if (code === "not_found") {
    return NOT_FOUND_MESSAGES[message.split(" ")[0] ?? ""] ?? "Не найдено.";
  }
  if (code === "validation") {
    return message;
  }
  if (code === "invalid_image") {
    // The server's reason is already in Russian (server/assets.ts).
    return `Не удалось загрузить картинку: ${message}.`;
  }
  if (code === "http_error") {
    return status >= 500
      ? `Сервер недоступен (код ${status}). Попробуйте позже.`
      : `Запрос не выполнен (код ${status}).`;
  }
  return CODE_MESSAGES[code] ?? message;
}

// A failed API call. `code` is the server's error code (e.g. "not_found",
// "last_owner"); `field` names the invalid input for validation errors;
// `details` are the server's (e.g. when to try again).
// `message` is the user-facing (Russian) text; `serverMessage` is the raw one.
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field?: string;
  readonly details: Record<string, unknown>;
  readonly serverMessage: string;

  constructor(
    status: number,
    code: string,
    message: string,
    field?: string,
    details: Record<string, unknown> = {},
  ) {
    super(localizeApiError(status, code, message, details));
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.field = field;
    this.details = details;
    this.serverMessage = message;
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
  error?: {
    code?: string;
    message?: string;
    details?: { field?: string } & Record<string, unknown>;
  };
}

// Reads an NDJSON body line by line; returns the last line.
async function readLines(body: ReadableStream<Uint8Array>, onLine: (line: unknown) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  let last: unknown = null;
  const take = (text: string) => {
    if (text.trim()) {
      last = JSON.parse(text);
      onLine(last);
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffered += decoder.decode(value, { stream: true });
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    for (const line of lines) take(line);
  }
  take(buffered);
  return last;
}

export function createApiClient({
  baseUrl,
  getToken,
  refreshToken,
  fetch: fetchImpl = globalThis.fetch,
}: ApiClientOptions) {
  // `file`: sent as the raw body; `blob`: the response body is returned as is;
  // `onLine`: the response is NDJSON, each line is handed over as it comes and
  // the last one is returned; `signal` cancels the request.
  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    options: {
      file?: Blob;
      blob?: boolean;
      onLine?(line: unknown): void;
      signal?: AbortSignal;
    } = {},
  ): Promise<T> {
    const { file, blob, onLine, signal } = options;
    const send = (token: string | undefined) =>
      fetchImpl(`${baseUrl}/api${path}`, {
        method,
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(body !== undefined && { "Content-Type": "application/json" }),
          ...(file && { "Content-Type": file.type || "application/octet-stream" }),
        },
        body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
        signal,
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
    if (blob && response.ok) {
      return (await response.blob()) as T;
    }
    if (onLine && response.ok && response.body) {
      return (await readLines(response.body, onLine)) as T;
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
        error?.details,
      );
    }
    return data as T;
  }

  return {
    get: <T>(path: string) => request<T>("GET", path),
    post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
    patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
    put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
    // A raw file posted, the NDJSON response read as it streams (progress).
    postStream: <T>(
      path: string,
      file: Blob,
      onLine: (line: unknown) => void,
      signal?: AbortSignal,
    ) => request<T>("POST", path, undefined, { file, onLine, signal }),
    // A JSON body posted, the NDJSON response read as it streams (the agent).
    postLines: <T>(
      path: string,
      body: unknown,
      onLine: (line: unknown) => void,
      signal?: AbortSignal,
    ) => request<T>("POST", path, body, { onLine, signal }),
    delete: (path: string) => request<void>("DELETE", path),
    // A binary response (images).
    // `signal` cancels it (the server stops what it was building).
    getBlob: (path: string, signal?: AbortSignal) =>
      request<Blob>("GET", path, undefined, { blob: true, signal }),
    // A file as the raw request body.
    upload: <T>(path: string, file: Blob) => request<T>("POST", path, undefined, { file }),
  };
}
