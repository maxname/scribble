import { Route, Routes } from "react-router";
import { AuthGate } from "./auth/AuthGate";
import { Layout, NotFound } from "./routes/Layout";
import { MembersPage } from "./routes/MembersPage";
import { PageRoute } from "./routes/PageRoute";
import { ProjectPage } from "./routes/ProjectPage";
import { ProjectsPage } from "./routes/ProjectsPage";

export function App() {
  return (
    <Routes>
      <Route element={<AuthGate />}>
        <Route element={<Layout />}>
          <Route index element={<ProjectsPage />} />
          <Route path="projects/:projectId" element={<ProjectPage />} />
          <Route path="projects/:projectId/members" element={<MembersPage />} />
          <Route path="projects/:projectId/pages/:pageId" element={<PageRoute />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}
