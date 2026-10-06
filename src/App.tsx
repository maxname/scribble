import { Link, Route, Routes } from "react-router";
import { AuthGate } from "@/auth/AuthGate";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { HomeTab } from "@/home/HomeTab";
import { ProjectTab } from "@/project/ProjectTab";
import { AppShell } from "@/shell/AppShell";

export function App() {
  return (
    <Routes>
      <Route element={<AuthGate />}>
        <Route element={<AppShell />}>
          <Route index element={<HomeTab />} />
          <Route path="projects/:projectId" element={<ProjectTab />} />
          <Route path="projects/:projectId/pages/:pageId" element={<ProjectTab />} />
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
