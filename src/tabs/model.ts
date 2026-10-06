// Pure tab logic. The active tab is not stored: it is derived from the URL
// ("/" = Home, "/projects/:id[/pages/:pageId]" = that project's tab), so
// browser back/forward and deep links keep working without a second source
// of truth. The store only remembers which project tabs are open (with the
// page last shown in each) and recently opened projects.

export const HOME = "home";
export const RECENTS_MAX = 8;

export interface ProjectTab {
  projectId: string;
  title: string;
  pageId: string | null;
}

export interface RecentProject {
  projectId: string;
  title: string;
  openedAt: number;
}

export interface TabsState {
  tabs: ProjectTab[];
  recents: RecentProject[];
}

export const EMPTY: TabsState = { tabs: [], recents: [] };

export interface OpenInput {
  projectId: string;
  title?: string;
  pageId?: string | null;
}

// Opens (or focuses) a project's tab; a project never gets two tabs. Known
// title/page are only overwritten when provided.
export function openTab(state: TabsState, input: OpenInput, now: number): TabsState {
  const existing = state.tabs.find((tab) => tab.projectId === input.projectId);
  const tab: ProjectTab = {
    projectId: input.projectId,
    title: input.title ?? existing?.title ?? "",
    pageId: input.pageId === undefined ? (existing?.pageId ?? null) : input.pageId,
  };
  const tabs = existing
    ? state.tabs.map((current) => (current.projectId === input.projectId ? tab : current))
    : [...state.tabs, tab];

  const recents = [
    { projectId: tab.projectId, title: tab.title, openedAt: now },
    ...state.recents.filter((recent) => recent.projectId !== tab.projectId),
  ].slice(0, RECENTS_MAX);

  return { tabs, recents };
}

export function updateTab(
  state: TabsState,
  projectId: string,
  patch: { title?: string; pageId?: string | null },
): TabsState {
  return {
    tabs: state.tabs.map((tab) => (tab.projectId === projectId ? { ...tab, ...patch } : tab)),
    recents:
      patch.title === undefined
        ? state.recents
        : state.recents.map((recent) =>
            recent.projectId === projectId ? { ...recent, title: patch.title as string } : recent,
          ),
  };
}

export function closeTab(state: TabsState, projectId: string): TabsState {
  return { ...state, tabs: state.tabs.filter((tab) => tab.projectId !== projectId) };
}

export function closeOtherTabs(state: TabsState, keepProjectId: string): TabsState {
  return { ...state, tabs: state.tabs.filter((tab) => tab.projectId === keepProjectId) };
}

export function closeAllTabs(state: TabsState): TabsState {
  return { ...state, tabs: [] };
}

// The project is gone for this user (deleted, left, access revoked).
export function forgetProject(state: TabsState, projectId: string): TabsState {
  return {
    tabs: state.tabs.filter((tab) => tab.projectId !== projectId),
    recents: state.recents.filter((recent) => recent.projectId !== projectId),
  };
}

// Which tab to show after closing `closedId` while `activeId` is shown: the
// active tab stays if it is another one; otherwise its right neighbour, then
// its left neighbour, then Home.
export function nextAfterClose(
  tabs: readonly ProjectTab[],
  closedId: string,
  activeId: string,
): string {
  if (closedId !== activeId) {
    return activeId;
  }
  const index = tabs.findIndex((tab) => tab.projectId === closedId);
  const neighbour = tabs[index + 1] ?? tabs[index - 1];
  return neighbour?.projectId ?? HOME;
}

export function projectPath(projectId: string, pageId?: string | null): string {
  return pageId ? `/projects/${projectId}/pages/${pageId}` : `/projects/${projectId}`;
}

export function tabPath(tabs: readonly ProjectTab[], id: string): string {
  if (id === HOME) {
    return "/";
  }
  const tab = tabs.find((current) => current.projectId === id);
  return projectPath(id, tab?.pageId);
}

// Drops malformed entries from persisted state (old versions, manual edits).
export function sanitize(value: unknown): TabsState {
  if (typeof value !== "object" || value === null) {
    return EMPTY;
  }
  const { tabs, recents } = value as Partial<Record<keyof TabsState, unknown>>;
  const isString = (item: unknown): item is string => typeof item === "string" && item !== "";
  const validTabs = Array.isArray(tabs)
    ? tabs.filter(
        (tab): tab is ProjectTab =>
          isString(tab?.projectId) &&
          typeof tab.title === "string" &&
          (tab.pageId === null || isString(tab.pageId)),
      )
    : [];
  const validRecents = Array.isArray(recents)
    ? recents.filter(
        (recent): recent is RecentProject =>
          isString(recent?.projectId) &&
          typeof recent.title === "string" &&
          typeof recent.openedAt === "number",
      )
    : [];
  const uniqueTabs = validTabs.filter(
    (tab, index) => validTabs.findIndex((other) => other.projectId === tab.projectId) === index,
  );
  return { tabs: uniqueTabs, recents: validRecents.slice(0, RECENTS_MAX) };
}
