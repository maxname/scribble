import { describe, expect, it, vi } from "vitest";
import { pngHeader } from "../../shared/testing.ts";
import type { AuthUser } from "../auth.ts";
import { StoreError } from "../db/errors.ts";
import type { Role } from "../permissions.ts";
import { createApp, DEFAULT_BODY_LIMIT, OWN_BODY_LIMITS } from "./app.ts";
import type { ApiStore } from "./store.ts";

const PID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const PAGE = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const ORIGIN = "http://localhost:5173";

const alice: AuthUser = { id: "alice", name: "alice", email: "alice@scribble.test" };

// Every store method fails loudly unless a test stubs it.
function stubStore(overrides: Partial<ApiStore> = {}): ApiStore {
  const handler: ProxyHandler<object> = {
    get: (_, key: string) =>
      key in overrides
        ? overrides[key as keyof ApiStore]
        : key === "upsertUser"
          ? async () => {}
          : async () => {
              throw new Error(`store.${key} was not stubbed`);
            },
  };
  return new Proxy({}, handler) as ApiStore;
}

// `role` is the caller's role in every project (null = not a member).
function setup(store: ApiStore, role: Role | null = "owner") {
  const notifier = { closeDocuments: vi.fn() };
  const withRole = new Proxy(store, {
    get: (target, key) => (key === "getProjectRole" ? async () => role : Reflect.get(target, key)),
  });
  const app = createApp({
    verifyToken: async (token) => {
      if (token !== "good") {
        throw new Error("bad token");
      }
      return alice;
    },
    store: withRole,
    notifier,
    corsOrigins: [ORIGIN],
  });
  const request = (method: string, path: string, body?: unknown, token = "good") =>
    app.request(path, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
  return { app, request, notifier };
}

async function errorOf(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

describe("authentication", () => {
  it("answers the health check without a token", async () => {
    const { request } = setup(stubStore());
    const response = await request("GET", "/api/health", undefined, "");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("rejects requests without a bearer token", async () => {
    const { request } = setup(stubStore());
    const response = await request("GET", "/api/me", undefined, "");
    expect(response.status).toBe(401);
    expect(await errorOf(response)).toBe("unauthorized");
  });

  it("rejects invalid tokens", async () => {
    const { request } = setup(stubStore());
    const response = await request("GET", "/api/me", undefined, "forged");
    expect(response.status).toBe(401);
  });

  it("upserts the user and returns them from /me", async () => {
    const upsertUser = vi.fn(async () => {});
    const { request } = setup(stubStore({ upsertUser }));
    const response = await request("GET", "/api/me");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(alice);
    expect(upsertUser).toHaveBeenCalledWith(alice);
  });

  it("maps an email clash on upsert to 409", async () => {
    const { request } = setup(
      stubStore({
        upsertUser: async () => {
          throw new StoreError("email_taken");
        },
      }),
    );
    const response = await request("GET", "/api/me");
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe("email_taken");
  });
});

describe("CORS", () => {
  it("answers preflight from allowed origins without a token", async () => {
    const { app } = setup(stubStore());
    const response = await app.request("/api/projects", {
      method: "OPTIONS",
      headers: {
        Origin: ORIGIN,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });

  it("does not allow other origins", async () => {
    const { app } = setup(stubStore());
    const response = await app.request("/api/projects", {
      method: "OPTIONS",
      headers: { Origin: "http://evil.example", "Access-Control-Request-Method": "GET" },
    });
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("authorization", () => {
  it("hides projects from non-members with 404", async () => {
    const { request } = setup(stubStore(), null);
    const response = await request("GET", `/api/projects/${PID}/pages`);
    expect(response.status).toBe(404);
    expect(await errorOf(response)).toBe("not_found");
  });

  it("returns 403 to members lacking the action", async () => {
    const { request } = setup(stubStore(), "viewer");
    const response = await request("POST", `/api/projects/${PID}/pages`, { name: "New" });
    expect(response.status).toBe(403);
    expect(await errorOf(response)).toBe("forbidden");
  });

  it("lets editors create pages", async () => {
    const createPage = vi.fn(async () => ({ id: PAGE }) as never);
    const { request } = setup(stubStore({ createPage }), "editor");
    const response = await request("POST", `/api/projects/${PID}/pages`, { name: "  New  " });
    expect(response.status).toBe(201);
    expect(createPage).toHaveBeenCalledWith(PID, "New", alice.id);
  });

  it("treats malformed ids as not found", async () => {
    const { request } = setup(stubStore());
    expect((await request("GET", "/api/projects/not-a-uuid")).status).toBe(404);
    expect((await request("GET", `/api/projects/${PID}/pages/123`)).status).toBe(404);
  });

  it("lets a member leave but not remove others", async () => {
    const changeMember = vi.fn(async () => null);
    const listProjectDocumentNames = vi.fn(async () => [`page:${PAGE}`]);
    const { request, notifier } = setup(
      stubStore({ changeMember, listProjectDocumentNames }),
      "viewer",
    );

    expect((await request("DELETE", `/api/projects/${PID}/members/someone-else`)).status).toBe(403);
    expect(changeMember).not.toHaveBeenCalled();

    expect((await request("DELETE", `/api/projects/${PID}/members/${alice.id}`)).status).toBe(204);
    expect(changeMember).toHaveBeenCalledWith(PID, { type: "remove", userId: alice.id }, alice.id);
    expect(notifier.closeDocuments).toHaveBeenCalledWith([`page:${PAGE}`]);
  });
});

describe("validation and errors", () => {
  it("rejects invalid names with field details", async () => {
    const { request } = setup(stubStore());
    const response = await request("POST", "/api/projects", { name: "   " });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: {
        code: "validation",
        message: "Название должно содержать от 1 до 120 символов",
        details: { field: "name" },
      },
    });
  });

  it("rejects malformed JSON", async () => {
    const { request } = setup(stubStore());
    const response = await request("POST", "/api/projects", "{not json");
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toBe("validation");
  });

  it("maps store errors to HTTP statuses", async () => {
    const { request } = setup(
      stubStore({
        deletePage: async () => {
          throw new StoreError("last_page", "a project must keep at least one page");
        },
      }),
    );
    const response = await request("DELETE", `/api/projects/${PID}/pages/${PAGE}`);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe("last_page");
  });

  it("reports unknown emails on invite as user_not_found", async () => {
    const { request } = setup(stubStore({ findUserByEmail: async () => null }));
    const response = await request("POST", `/api/projects/${PID}/members`, {
      email: "ghost@scribble.test",
      role: "viewer",
    });
    expect(response.status).toBe(404);
    expect(await errorOf(response)).toBe("user_not_found");
  });

  it("hides internal errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { request } = setup(
      stubStore({
        listProjects: async () => {
          throw new Error("connection refused at 10.0.0.5");
        },
      }),
    );
    const response = await request("GET", "/api/projects");
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "internal", message: "internal server error" },
    });
  });

  it("returns 404 for unknown routes", async () => {
    const { request } = setup(stubStore());
    expect((await request("GET", "/api/nope")).status).toBe(404);
  });
});

describe("collab re-authorization", () => {
  it("closes the deleted page's document", async () => {
    const { request, notifier } = setup(stubStore({ deletePage: async () => `page:${PAGE}` }));
    expect((await request("DELETE", `/api/projects/${PID}/pages/${PAGE}`)).status).toBe(204);
    expect(notifier.closeDocuments).toHaveBeenCalledWith([`page:${PAGE}`]);
  });

  it("closes all project documents after a role change", async () => {
    const { request, notifier } = setup(
      stubStore({
        changeMember: async () => ({ userId: "bob", name: "bob", email: "b@x.io", role: "viewer" }),
        listProjectDocumentNames: async () => [`page:${PAGE}`, `component:${PID}`],
      }),
    );
    const response = await request("PATCH", `/api/projects/${PID}/members/bob`, { role: "viewer" });
    expect(response.status).toBe(200);
    expect(notifier.closeDocuments).toHaveBeenCalledWith([`page:${PAGE}`, `component:${PID}`]);
  });
});

describe("style presets", () => {
  const style = {
    strokeColor: "#6c8ebf",
    strokeWidth: 2,
    strokeStyle: "dashed",
    fillColor: "#dae8fc",
    fillStyle: "gradient",
    gradientColor: "auto",
    gradientDirection: "south",
    radius: 8,
    shadow: true,
    startArrow: "none",
    endArrow: "triangle",
    routing: "straight",
    fontFamily: "sans",
    fontSize: 14,
    bold: false,
    italic: false,
    underline: false,
    textColor: "ink",
    textAlign: "center",
    verticalAlign: "middle",
  };

  it("lets editors save a validated preset", async () => {
    const createPreset = vi.fn(async (projectId: string, name: string) => ({
      id: PAGE,
      projectId,
      name,
      style,
      createdAt: "2026-01-01T00:00:00.000Z",
    }));
    const { request } = setup(stubStore({ createPreset } as Partial<ApiStore>), "editor");
    const response = await request("POST", `/api/projects/${PID}/presets`, {
      name: " Service ",
      style,
    });
    expect(response.status).toBe(201);
    expect(createPreset).toHaveBeenCalledWith(PID, "Service", style, "alice");
  });

  it("rejects malformed styles and viewers", async () => {
    const { request } = setup(stubStore(), "editor");
    const bad = await request("POST", `/api/projects/${PID}/presets`, {
      name: "x",
      style: { ...style, strokeColor: "red" },
    });
    expect(bad.status).toBe(400);
    expect(await errorOf(bad)).toBe("validation");

    const asViewer = setup(stubStore(), "viewer");
    const forbidden = await asViewer.request("POST", `/api/projects/${PID}/presets`, {
      name: "x",
      style,
    });
    expect(forbidden.status).toBe(403);
  });

  it("lists for every member and deletes for editors", async () => {
    const listPresets = vi.fn(async () => []);
    const viewer = setup(stubStore({ listPresets }), "viewer");
    expect((await viewer.request("GET", `/api/projects/${PID}/presets`)).status).toBe(200);

    const deletePreset = vi.fn(async () => false);
    const editor = setup(stubStore({ deletePreset }), "editor");
    const missing = await editor.request("DELETE", `/api/projects/${PID}/presets/${PAGE}`);
    expect(missing.status).toBe(404);
  });

  it("maps the preset limit to 409", async () => {
    const createPreset = vi.fn(async () => {
      throw new StoreError("preset_limit");
    });
    const { request } = setup(stubStore({ createPreset }), "owner");
    const response = await request("POST", `/api/projects/${PID}/presets`, { name: "x", style });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe("preset_limit");
  });
});

describe("page block index", () => {
  const pages = [
    {
      id: PAGE,
      name: "Схема",
      blocks: [{ id: "db", name: "Postgres", form: "database", frame: "PROD" }],
    },
  ];

  it("lists every page's blocks for every member", async () => {
    const listProjectBlocks = vi.fn(async () => pages);
    const { request } = setup(stubStore({ listProjectBlocks }), "viewer");
    const response = await request("GET", `/api/projects/${PID}/blocks`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ pages });
    expect(listProjectBlocks).toHaveBeenCalledWith(PID);
  });

  it("hides the project from non-members and unknown ids", async () => {
    const outsider = setup(stubStore(), null);
    const hidden = await outsider.request("GET", `/api/projects/${PID}/blocks`);
    expect(hidden.status).toBe(404);
    const { request } = setup(stubStore(), "owner");
    expect((await request("GET", "/api/projects/not-a-uuid/blocks")).status).toBe(404);
  });
});

describe("project templates", () => {
  const templates = [
    {
      id: "seq-1",
      kind: "sequence" as const,
      name: "Оплата заказа",
      count: 4,
      frame: "PROD",
      page: PAGE,
      pageName: "Схема",
    },
  ];
  const node = { id: "seq-1", type: "sequence", x: 0, y: 0, width: 600, height: 300 };

  it("lists every page's diagrams and gives one's node to every member", async () => {
    const listProjectTemplates = vi.fn(async () => templates);
    const getProjectTemplate = vi.fn(async () => node);
    const { request } = setup(stubStore({ listProjectTemplates, getProjectTemplate }), "viewer");
    const list = await request("GET", `/api/projects/${PID}/templates`);
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ templates });
    expect(listProjectTemplates).toHaveBeenCalledWith(PID);
    const one = await request("GET", `/api/projects/${PID}/templates/${PAGE}/seq-1`);
    expect(one.status).toBe(200);
    expect(await one.json()).toEqual({ node });
    expect(getProjectTemplate).toHaveBeenCalledWith(PID, PAGE, "seq-1");
  });

  it("answers 404 for a missing template, a bad page id and non-members", async () => {
    const getProjectTemplate = vi.fn(async () => null);
    const { request } = setup(stubStore({ getProjectTemplate }), "owner");
    const missing = await request("GET", `/api/projects/${PID}/templates/${PAGE}/gone`);
    expect(missing.status).toBe(404);
    expect(await errorOf(missing)).toBe("not_found");
    expect((await request("GET", `/api/projects/${PID}/templates/x/seq-1`)).status).toBe(404);
    const long = "a".repeat(101);
    expect((await request("GET", `/api/projects/${PID}/templates/${PAGE}/${long}`)).status).toBe(
      404,
    );
    const outsider = setup(stubStore(), null);
    expect((await outsider.request("GET", `/api/projects/${PID}/templates`)).status).toBe(404);
  });
});

describe("image library (assets)", () => {
  const PNG = pngHeader(64, 64, 100);
  const upload = (app: ReturnType<typeof setup>["app"], body: BodyInit, query = "?name=db.png") =>
    app.request(`/api/projects/${PID}/assets${query}`, {
      method: "POST",
      headers: { Authorization: "Bearer good", "Content-Type": "application/octet-stream" },
      body,
    });
  const record = {
    id: PAGE,
    projectId: PID,
    name: "db.png",
    mime: "image/png",
    size: PNG.length,
    createdAt: "2026-01-01T00:00:00.000Z",
  };

  it("lets editors upload a PNG, typed by its content", async () => {
    const createAsset = vi.fn(async () => record);
    const { app } = setup(stubStore({ createAsset } as Partial<ApiStore>), "editor");
    const response = await upload(app, PNG);
    expect(response.status).toBe(201);
    expect(createAsset).toHaveBeenCalledWith(PID, "db.png", "image/png", PNG, "alice");
  });

  it("rejects unsafe SVGs, other files, missing names and viewers", async () => {
    const { app } = setup(stubStore(), "editor");
    const unsafe = await upload(app, '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
    expect(unsafe.status).toBe(400);
    expect(await errorOf(unsafe)).toBe("invalid_image");
    expect((await upload(app, "GIF89a")).status).toBe(400);
    expect(await errorOf(await upload(app, PNG, ""))).toBe("validation");

    const viewer = setup(stubStore(), "viewer");
    expect((await upload(viewer.app, PNG)).status).toBe(403);
  });

  it("refuses files over the size limit", async () => {
    const { app } = setup(stubStore(), "editor");
    const big = new Uint8Array(512 * 1024 + 1);
    big.set(PNG);
    const response = await upload(app, big);
    expect(response.status).toBe(413);
    expect(await errorOf(response)).toBe("too_large");
  });

  it("serves the bytes to every member, inert and cacheable", async () => {
    const getAssetFile = vi.fn(async () => ({
      mime: "image/svg+xml" as const,
      data: Buffer.from("<svg/>"),
    }));
    const { request } = setup(stubStore({ getAssetFile }), "viewer");
    const response = await request("GET", `/api/projects/${PID}/assets/${PAGE}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.text()).toBe("<svg/>");
  });

  it("lists for members, 404s missing files and deletes for editors", async () => {
    const listAssets = vi.fn(async () => [record]);
    const viewer = setup(stubStore({ listAssets } as Partial<ApiStore>), "viewer");
    expect(await (await viewer.request("GET", `/api/projects/${PID}/assets`)).json()).toEqual([
      record,
    ]);
    const missing = setup(stubStore({ getAssetFile: async () => null }), "viewer");
    expect((await missing.request("GET", `/api/projects/${PID}/assets/${PAGE}`)).status).toBe(404);
    const viewerDelete = await viewer.request("DELETE", `/api/projects/${PID}/assets/${PAGE}`);
    expect(viewerDelete.status).toBe(403);
    const editor = setup(stubStore({ deleteAsset: async () => true }), "editor");
    expect((await editor.request("DELETE", `/api/projects/${PID}/assets/${PAGE}`)).status).toBe(
      204,
    );
  });

  it("maps the projects a user may own to 409 with the limit", async () => {
    const createProject = vi.fn(async () => {
      throw new StoreError("project_limit", "a user can own at most 3 projects", { limit: 3 });
    });
    const { request } = setup(stubStore({ createProject }));
    const response = await request("POST", "/api/projects", { name: "Ещё" });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "project_limit",
        message: "a user can own at most 3 projects",
        details: { limit: 3 },
      },
    });
  });

  it("maps the library limit to 409", async () => {
    const createAsset = vi.fn(async () => {
      throw new StoreError("asset_limit");
    });
    const { app } = setup(stubStore({ createAsset }), "owner");
    const response = await upload(app, PNG);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe("asset_limit");
  });
});

describe("request body limit", () => {
  const MB = 1024 * 1024;
  const json = { Authorization: "Bearer good", "Content-Type": "application/json" };
  const createProject = () =>
    vi.fn(async (_: string, name: string) => ({ project: { id: PID, name } }));

  it("accepts small JSON bodies", async () => {
    const create = createProject();
    const { request } = setup(stubStore({ createProject: create } as unknown as Partial<ApiStore>));
    const response = await request("POST", "/api/projects", { name: "Схема" });
    expect(response.status).toBe(201);
    expect(create).toHaveBeenCalledWith("alice", "Схема");
  });

  it("refuses JSON bodies over 1 MB, even when the schema would drop the extra field", async () => {
    const create = createProject();
    const { request } = setup(stubStore({ createProject: create } as unknown as Partial<ApiStore>));
    const response = await request("POST", "/api/projects", {
      name: "Схема",
      padding: "x".repeat(1.1 * MB),
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      error: {
        code: "body_too_large",
        message: "request body is larger than 1 MB",
        details: { limit: MB },
      },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a declared length over 1 MB without reading the body", async () => {
    const { app } = setup(stubStore(), "editor");
    const response = await app.request(`/api/projects/${PID}/pages`, {
      method: "POST",
      headers: { ...json, "Content-Length": String(MB + 1) },
      body: "{}",
    });
    expect(response.status).toBe(413);
    expect(await errorOf(response)).toBe("body_too_large");
  });

  it("stops reading a streamed body once it passes 1 MB", async () => {
    const { app } = setup(stubStore());
    const chunk = new TextEncoder().encode(" ".repeat(256 * 1024));
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 40) {
          controller.close();
        } else {
          controller.enqueue(chunk);
        }
      },
    });
    const response = await app.request("/api/projects", {
      method: "POST",
      headers: json,
      body,
      duplex: "half",
    } as RequestInit);
    expect(response.status).toBe(413);
    expect(pulled).toBeLessThan(10);
  });

  it("still takes large raw files on the import route", async () => {
    const { app } = setup(stubStore());
    const response = await app.request("/api/projects/import?name=x", {
      method: "POST",
      headers: { Authorization: "Bearer good", "Content-Type": "application/octet-stream" },
      body: new Uint8Array(2 * MB),
    });
    // Read past the default limit: the bytes are simply not a project file.
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toBe("bad_file");
  });

  it("lets the agent take conversations over 1 MB", async () => {
    const { app } = setup(stubStore(), "editor");
    const response = await app.request(`/api/projects/${PID}/pages/${PAGE}/agent`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ messages: [{ role: "user", text: "x".repeat(2 * MB) }] }),
    });
    // Past the body limits; this app has no agent configured.
    expect(response.status).toBe(503);
  });

  // The routes exempt from the default cap must enforce their own limit: past
  // both, the answer is the route's own.
  it.each(Object.entries(OWN_BODY_LIMITS))("%s enforces its own limit", async (route, limit) => {
    const [method = "", pattern = ""] = route.split(" ");
    const path = pattern.replace(/:[a-z]+/g, PID);
    const { app } = setup(stubStore(), "owner");
    const response = await app.request(path, {
      method,
      headers: { ...json, "Content-Length": String(Math.max(limit, DEFAULT_BODY_LIMIT) + 1) },
      body: "{}",
    });
    expect(response.status).toBe(413);
    // The agent's routes take JSON (a request too big), the others files.
    expect(await errorOf(response)).toBe(route.includes("/agent") ? "body_too_large" : "too_large");
  });
});
