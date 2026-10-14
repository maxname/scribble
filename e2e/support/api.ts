// The REST API as a test user: arranging and checking data without the UI.

import type { APIRequestContext } from "@playwright/test";
import type { MemberRecord } from "../../server/db/members.ts";
import type { PageRecord } from "../../server/db/pages.ts";
import type { ProjectRecord } from "../../server/db/projects.ts";
import type { Role } from "../../server/permissions.ts";
import { accessToken } from "./auth.ts";
import { API_URL, USERS, type UserName } from "./env.ts";

export type { MemberRecord, PageRecord, ProjectRecord, Role };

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

  listPages(projectId: string): Promise<PageRecord[]> {
    return this.call("GET", `/projects/${projectId}/pages`);
  }

  createPage(projectId: string, name: string): Promise<PageRecord> {
    return this.call("POST", `/projects/${projectId}/pages`, { name });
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
