import { useCallback } from "react";
import { matchPath, useLocation, useNavigate } from "react-router";
import { HOME, nextAfterClose, tabPath } from "@/tabs/model";
import { useTabs } from "@/tabs/store";

export interface ActiveRoute {
  activeId: string;
  projectId?: string;
  pageId?: string;
}

// The active tab comes from the URL: "/" is Home, "/projects/:id[/pages/:pageId]"
// is that project's tab.
export function useActiveRoute(): ActiveRoute {
  const { pathname } = useLocation();
  const page = matchPath("/projects/:projectId/pages/:pageId", pathname);
  const project = page ?? matchPath("/projects/:projectId", pathname);
  const projectId = project?.params.projectId;
  return projectId
    ? { activeId: projectId, projectId, pageId: page?.params.pageId }
    : { activeId: HOME };
}

export function useTabActions() {
  const navigate = useNavigate();
  const { activeId } = useActiveRoute();

  const select = useCallback(
    (id: string) => void navigate(tabPath(useTabs.getState().tabs, id)),
    [navigate],
  );

  // Removes the tab (or the whole project, when it is gone for this user) and
  // moves to the neighbouring tab if the closed one was showing.
  const dismiss = useCallback(
    (projectId: string, how: "close" | "forget") => {
      const store = useTabs.getState();
      const next = nextAfterClose(store.tabs, projectId, activeId);
      if (how === "forget") {
        store.forget(projectId);
      } else {
        store.close(projectId);
      }
      if (next !== activeId) {
        void navigate(tabPath(useTabs.getState().tabs, next), { replace: how === "forget" });
      }
    },
    [activeId, navigate],
  );

  const closeOthers = useCallback(
    (projectId: string) => {
      useTabs.getState().closeOthers(projectId);
      if (activeId !== HOME && activeId !== projectId) {
        void navigate(tabPath(useTabs.getState().tabs, projectId));
      }
    },
    [activeId, navigate],
  );

  const closeAll = useCallback(() => {
    useTabs.getState().closeAll();
    if (activeId !== HOME) {
      void navigate("/");
    }
  }, [activeId, navigate]);

  return {
    select,
    close: (projectId: string) => dismiss(projectId, "close"),
    forget: (projectId: string) => dismiss(projectId, "forget"),
    closeOthers,
    closeAll,
  };
}
