// The REST API as a test user: arranging and checking data without the UI.

import type { APIRequestContext } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import type { ComponentRecord } from "../../server/db/components.ts";
import type { MemberRecord } from "../../server/db/members.ts";
import type { PageRecord } from "../../server/db/pages.ts";
import type { ProjectRecord } from "../../server/db/projects.ts";
import type { Role } from "../../server/permissions.ts";
import { accessToken } from "./auth.ts";
import { API_URL, USERS, type UserName } from "./env.ts";
import { type FilePage, projectFile } from "./project-file.ts";

export type { ComponentRecord, MemberRecord, PageRecord, ProjectRecord, Role };

// How often a busy export or import is tried again (50 ms more each time: ~10 s).
const BUSY_RETRIES = 20;

// A node as the page document stores it: flat fields (src/canvas/doc.ts).
export interface StoredNode {
  id: string;
  type: string;
  text?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  [field: string]: unknown;
}

export interface ApiResponse<T> {
  status: number;
  body: T;
}

// A non-2xx answer: `{ error: { code, message } }` from the server.
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(status: number, code: string | undefined, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class ApiClient {
  readonly user: UserName;
  private readonly request: APIRequestContext;

  constructor(request: APIRequestContext, user: UserName) {
    this.request = request;
    this.user = user;
  }

  // Any call; the status is the caller's to check (permission tests).
  async raw<T = unknown>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
    const response = await this.request.fetch(`${API_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${await accessToken(this.user)}` },
      ...(body !== undefined && { data: body }),
    });
    const text = await response.text();
    return { status: response.status(), body: (text ? JSON.parse(text) : null) as T };
  }

  // A call that must succeed; throws ApiError otherwise.
  async call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.raw<T>(method, path, body);
    if (response.status >= 400) {
      const error = (response.body as { error?: { code?: string; message?: string } } | null)
        ?.error;
      throw new ApiError(
        response.status,
        error?.code,
        `${method} ${path} as ${this.user}: ${response.status} ${error?.code ?? ""} ${error?.message ?? ""}`.trim(),
      );
    }
    return response.body;
  }

  me(): Promise<{ id: string; name: string; email: string }> {
    return this.call("GET", "/me");
  }

  createProject(name: string): Promise<ProjectRecord> {
    return this.call("POST", "/projects", { name });
  }

  // A project from a .scribble file (POST /projects/import streams its
  // progress as NDJSON lines, the last one with the project or an error).
  // Only a couple of imports run at once (429 `busy` past them): parallel
  // tests wait their turn.
  async importProject(name: string, file: Uint8Array): Promise<ProjectRecord> {
    const path = `/projects/import?name=${encodeURIComponent(name)}`;
    const post = async () =>
      this.request.post(`${API_URL}${path}`, {
        headers: {
          Authorization: `Bearer ${await accessToken(this.user)}`,
          "Content-Type": "application/zip",
        },
        data: Buffer.from(file),
      });
    let response = await post();
    for (let attempt = 1; response.status() === 429 && attempt <= BUSY_RETRIES; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
      response = await post();
    }
    const lines = (await response.text())
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as { project?: ProjectRecord; error?: { code?: string } });
    const last = lines.at(-1);
    if (!response.ok() || !last?.project) {
      throw new ApiError(
        response.status(),
        last?.error?.code,
        `POST ${path} as ${this.user}: ${response.status()} ${last?.error?.code ?? ""}`.trim(),
      );
    }
    return last.project;
  }

  getProject(projectId: string): Promise<ProjectRecord> {
    return this.call("GET", `/projects/${projectId}`);
  }

  // Already gone counts as deleted.
  async deleteProject(projectId: string): Promise<void> {
    const { status } = await this.raw("DELETE", `/projects/${projectId}`);
    if (status !== 204 && status !== 404) {
      throw new ApiError(status, undefined, `DELETE /projects/${projectId}: ${status}`);
    }
  }

  // A new project holding `pages` (their nodes as the page document stores
  // them), imported from a .scribble file built here; its id.
  async importPages(name: string, pages: readonly FilePage[]): Promise<string> {
    return (await this.importProject(name, projectFile(name, pages))).id;
  }

  listPages(projectId: string): Promise<PageRecord[]> {
    return this.call("GET", `/projects/${projectId}/pages`);
  }

  createPage(projectId: string, name: string): Promise<PageRecord> {
    return this.call("POST", `/projects/${projectId}/pages`, { name });
  }

  // A page's nodes as the server stored them (the export's page file, in
  // z-order). Storing follows edits after a debounce: poll for what you expect.
  // The server builds only a couple of exports at once (429 `busy` past
  // them): parallel tests wait their turn.
  async storedNodes(projectId: string, pageId: string): Promise<StoredNode[]> {
    const path = `/projects/${projectId}/export?page=${pageId}&icons=0&styles=0`;
    let response = await this.exportPage(path);
    for (let attempt = 1; response.status() === 429 && attempt <= BUSY_RETRIES; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
      response = await this.exportPage(path);
    }
    if (!response.ok()) {
      throw new ApiError(
        response.status(),
        undefined,
        `GET ${path} as ${this.user}: ${response.status()}`,
      );
    }
    const files = unzipSync(new Uint8Array(await response.body()));
    const page = files["pages/1.json"];
    if (!page) {
      throw new Error(`The export of page ${pageId} has no page file`);
    }
    return (JSON.parse(strFromU8(page)) as { nodes: StoredNode[] }).nodes;
  }

  private async exportPage(path: string) {
    return this.request.get(`${API_URL}${path}`, {
      headers: { Authorization: `Bearer ${await accessToken(this.user)}` },
    });
  }

  // The project's live components with their masters (the server derives a
  // master when it stores the component's document: poll for it).
  listComponents(projectId: string): Promise<ComponentRecord[]> {
    return this.call("GET", `/projects/${projectId}/components`);
  }

  listMembers(projectId: string): Promise<MemberRecord[]> {
    return this.call("GET", `/projects/${projectId}/members`);
  }

  // `who` is a test user's name or any registered user's email. Users must
  // have signed in once; the setup project signs in every test user.
  addMember(projectId: string, who: UserName | string, role: Role): Promise<MemberRecord> {
    const email = who in USERS ? USERS[who as UserName].email : who;
    return this.call("POST", `/projects/${projectId}/members`, { email, role });
  }
}
