import { Link, useParams } from "react-router";
import { usePage, useProject } from "../api/queries";
import { type CollabStatus, useCollabDoc } from "../collab/useCollabDoc";
import { QueryState } from "../ui/QueryState";

const COLLAB_URL = import.meta.env.VITE_COLLAB_URL ?? "ws://127.0.0.1:1234";

const STATUS_LABEL: Record<CollabStatus, string> = {
  connecting: "Connecting…",
  synced: "Connected",
  unauthorized: "Page deleted or access revoked",
  disconnected: "Disconnected, retrying…",
};

// Placeholder for the infinite canvas: proves the page document opens with the
// right permissions. The Pixi.js canvas mounts here in a later iteration.
export function PageRoute() {
  const { projectId = "", pageId = "" } = useParams();
  const project = useProject(projectId);
  const page = usePage(projectId, pageId);

  return (
    <QueryState query={project} what="project">
      {(projectData) => (
        <QueryState query={page} what="page">
          {(pageData) => (
            <section>
              <p>
                <Link to={`/projects/${projectData.id}`}>← {projectData.name}</Link>
              </p>
              <h1>{pageData.name}</h1>
              <CanvasPlaceholder documentName={`page:${pageData.id}`} />
            </section>
          )}
        </QueryState>
      )}
    </QueryState>
  );
}

function CanvasPlaceholder({ documentName }: { documentName: string }) {
  const { status, readOnly } = useCollabDoc(documentName, COLLAB_URL);
  return (
    <div className="canvas-placeholder">
      <p aria-live="polite">
        {status === "unauthorized" ? (
          <strong role="alert">{STATUS_LABEL.unauthorized}</strong>
        ) : (
          STATUS_LABEL[status]
        )}
        {status === "synced" && readOnly && <span className="badge badge-viewer">View only</span>}
      </p>
      <p className="muted">The infinite canvas will live here.</p>
    </div>
  );
}
