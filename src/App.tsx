import { lazy, type ReactNode, Suspense } from "react";
import { Link, Route, Routes } from "react-router";
import { AuthGate } from "@/auth/AuthGate";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { AppShell } from "@/shell/AppShell";

// Tabs are split into their own chunks: the project tab brings Yjs, the
// collab provider and the resizable layout, which Home does not need.
const HomeTab = lazy(() => import("@/home/HomeTab").then((m) => ({ default: m.HomeTab })));
const ProjectTab = lazy(() =>
  import("@/project/ProjectTab").then((m) => ({ default: m.ProjectTab })),
);

function TabContent({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="flex h-full items-center justify-center">
          <Spinner />
        </div>
      }
    >
      {children}
    </Suspense>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<AuthGate />}>
        <Route element={<AppShell />}>
          <Route
            index
            element={
              <TabContent>
                <HomeTab />
              </TabContent>
            }
          />
          <Route
            path="projects/:projectId"
            element={
              <TabContent>
                <ProjectTab />
              </TabContent>
            }
          />
          <Route
            path="projects/:projectId/pages/:pageId"
            element={
              <TabContent>
                <ProjectTab />
              </TabContent>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}

function NotFound() {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyTitle>Page not found</EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button size="sm" variant="outline" nativeButton={false} render={<Link to="/" />}>
          Go home
        </Button>
      </EmptyContent>
    </Empty>
  );
}
