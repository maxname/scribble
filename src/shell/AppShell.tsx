import { useEffect, useState } from "react";
import { useAuth } from "react-oidc-context";
import { Outlet } from "react-router";
import { ThemeToggle } from "@/components/theme-toggle";
import { hydrateTabsFor, useTabs } from "@/tabs/store";
import { TabStrip } from "./TabStrip";
import { useActiveRoute } from "./tabs-routing";
import { UserMenu } from "./UserMenu";

// Loads the signed-in user's saved tabs, then keeps the project in the URL
// registered as an open tab (so deep links open a tab too).
function useTabsSync() {
  const userId = useAuth().user?.profile.sub;
  const [hydratedFor, setHydratedFor] = useState<string | null>(null);
  const { projectId, pageId } = useActiveRoute();

  useEffect(() => {
    if (!userId) {
      return;
    }
    let cancelled = false;
    void hydrateTabsFor(userId).then(() => {
      if (!cancelled) {
        setHydratedFor(userId);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const hydrated = hydratedFor !== null && hydratedFor === userId;
  useEffect(() => {
    if (hydrated && projectId) {
      useTabs.getState().open({ projectId, pageId });
    }
  }, [hydrated, projectId, pageId]);
}

export function AppShell() {
  useTabsSync();

  return (
    <div className="flex h-svh flex-col">
      <header className="relative z-10 flex h-12 shrink-0 items-center gap-3 border-b border-sidebar-border bg-sidebar pr-2 pl-4">
        <span className="flex shrink-0 items-center gap-1.5 font-display text-[17px] font-semibold tracking-[-0.02em]">
          <span aria-hidden className="size-2 rotate-45 rounded-[2px] bg-primary" />
          scribble
        </span>
        <TabStrip />
        <div className="min-w-4 flex-1" />
        <div className="flex shrink-0 items-center gap-1">
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>
      <main className="min-h-0 flex-1">
        <Outlet />
      </main>
    </div>
  );
}
