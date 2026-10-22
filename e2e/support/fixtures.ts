// The browser tests' `test`: Playwright's, with the page signed in as a test
// user (`test.use({ user: "viewer" })`, null = signed out), more signed-in
// clients (`asUser`), the REST API as a user (`api`, `apiAs`), throwaway
// projects (`createProject`, deleted after the test) and the agent played by
// the test (`mockAgent`).

import { type BrowserContext, test as base, type Page } from "@playwright/test";
import { AgentMock, type AgentStatus } from "./agent.ts";
import { ApiClient, type Role } from "./api.ts";
import { restoreSession } from "./auth.ts";
import { storageStatePath, type UserName } from "./env.ts";
import { type FilePage, projectFile } from "./project-file.ts";

export { expect } from "@playwright/test";

export interface TestProject {
  id: string;
  name: string;
  owner: UserName;
  // Its first page.
  pageId: string;
}

export interface ProjectOptions {
  // Default: the test's title.
  label?: string;
  // Default: dev, whoever the test signs in as.
  owner?: UserName;
  // Other test users to add, with their roles.
  members?: Partial<Record<UserName, Role>>;
  // Its pages with their content (imported from a .scribble file built
  // here, support/project-file.ts) instead of one empty page.
  pages?: readonly FilePage[];
  // A whole .scribble file to import instead (e.g. support/mockup-project.ts).
  file?: (name: string) => Uint8Array;
}

interface Options {
  // Who `page` (and `api`) is signed in as; null = nobody.
  user: UserName | null;
}

interface Fixtures {
  // A new, independent client (its own browser context) signed in as `user`;
  // its context is `page.context()`. Call it twice for two clients of one user.
  asUser: (user: UserName) => Promise<Page>;
  // The REST API as `user` (dev when signed out).
  api: ApiClient;
  apiAs: (user: UserName) => ApiClient;
  // A project named «e2e-… <label>» with its first page, owned by `owner`
  // and shared with `members`; deleted by its owner when the test ends.
  createProject: (options?: ProjectOptions) => Promise<TestProject>;
  // The agent on a client (default: `page`), answered by the test instead of
  // a model (e2e/support/agent.ts); install it before the page opens.
  mockAgent: (client?: Page, status?: AgentStatus) => Promise<AgentMock>;
}

export const test = base.extend<Options & Fixtures>({
  user: ["dev", { option: true }],

  storageState: async ({ user }, use) => {
    await use(user ? storageStatePath(user) : undefined);
  },

  context: async ({ context, user }, use) => {
    if (user) {
      await restoreSession(context, user);
    }
    await use(context);
  },

  asUser: async (
    {
      browser,
      baseURL,
      viewport,
      locale,
      timezoneId,
      colorScheme,
      deviceScaleFactor,
      userAgent,
      hasTouch,
      isMobile,
    },
    use,
  ) => {
    const contexts: BrowserContext[] = [];
    await use(async (user) => {
      const context = await browser.newContext({
        baseURL,
        viewport,
        locale,
        timezoneId,
        colorScheme,
        deviceScaleFactor,
        userAgent,
        hasTouch,
        isMobile,
        storageState: storageStatePath(user),
      });
      contexts.push(context);
      await restoreSession(context, user);
      return context.newPage();
    });
    await Promise.all(contexts.map((context) => context.close()));
  },

  apiAs: async ({ request }, use) => {
    await use((user) => new ApiClient(request, user));
  },

  api: async ({ apiAs, user }, use) => {
    await use(apiAs(user ?? "dev"));
  },

  createProject: async ({ apiAs }, use, testInfo) => {
    const created: TestProject[] = [];
    await use(async ({ label = testInfo.title, owner = "dev", members = {}, pages, file } = {}) => {
      const api = apiAs(owner);
      const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const name = `e2e-${unique} ${label}`.trim().slice(0, 120);
      const project = file
        ? await api.importProject(name, file(name))
        : pages
          ? await api.importProject(name, projectFile(name, pages))
          : await api.createProject(name);
      const [first] = await api.listPages(project.id);
      const result: TestProject = {
        id: project.id,
        name: project.name,
        owner,
        pageId: first?.id ?? "",
      };
      created.push(result);
      for (const [member, role] of Object.entries(members)) {
        await api.addMember(project.id, member, role);
      }
      return result;
    });
    for (const project of created.reverse()) {
      await apiAs(project.owner).deleteProject(project.id);
    }
  },

  mockAgent: async ({ page }, use) => {
    const mocks: AgentMock[] = [];
    await use(async (client = page, status) => {
      const mock = await AgentMock.install(client, status);
      mocks.push(mock);
      return mock;
    });
    await Promise.all(mocks.map((mock) => mock.close()));
  },
});
