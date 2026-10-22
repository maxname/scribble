import { lazy, type ReactNode, Suspense } from "react";
import { Link, Route, Routes } from "react-router";
import { AuthGate } from "@/auth/AuthGate";
import { StateScreen } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useDocumentTitle } from "@/lib/document-title";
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
  useDocumentTitle("Страница не найдена");
  return (
    <StateScreen
      media={
        <span className="font-display font-semibold text-6xl text-input tracking-[-0.03em]">
          404
        </span>
      }
      title="Страница не найдена"
      description="Проверьте ссылку или вернитесь к списку проектов."
      action={
        <Button variant="outline" nativeButton={false} render={<Link to="/" />}>
          На главную
        </Button>
      }
    />
  );
}
