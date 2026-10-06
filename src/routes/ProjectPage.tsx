import { type FormEvent, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  useComponents,
  useCreatePage,
  useDeletePage,
  useDeleteProject,
  usePages,
  useProject,
  useRenamePage,
  useRenameProject,
  useReorderPages,
} from "../api/queries";
import type { Page, Project } from "../api/types";
import { errorMessage, QueryState } from "../ui/QueryState";
import { RoleBadge } from "../ui/RoleBadge";

export function ProjectPage() {
  const { projectId = "" } = useParams();
  const project = useProject(projectId);

  return (
    <QueryState query={project} what="project">
      {(data) => <ProjectView project={data} />}
    </QueryState>
  );
}

function ProjectView({ project }: { project: Project }) {
  const isOwner = project.role === "owner";
  const canEdit = project.role !== "viewer";

  return (
    <section>
      <p>
        <Link to="/">← Projects</Link>
      </p>
      <ProjectHeader project={project} />
      <nav className="tabs">
        <Link to={`/projects/${project.id}/members`}>Members</Link>
      </nav>
      <PageList projectId={project.id} canEdit={canEdit} />
      <ComponentRegistry projectId={project.id} />
      {isOwner && <DangerZone project={project} />}
    </section>
  );
}

function ProjectHeader({ project }: { project: Project }) {
  const rename = useRenameProject(project.id);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);

  if (!editing) {
    return (
      <header className="row">
        <h1>{project.name}</h1>
        <RoleBadge role={project.role} />
        {project.role === "owner" && (
          <button
            type="button"
            onClick={() => {
              setName(project.name);
              setEditing(true);
            }}
          >
            Rename
          </button>
        )}
      </header>
    );
  }

  return (
    <form
      className="inline-form"
      onSubmit={(event) => {
        event.preventDefault();
        rename.mutate(name.trim(), { onSuccess: () => setEditing(false) });
      }}
    >
      <input
        aria-label="Project name"
        value={name}
        maxLength={120}
        onChange={(event) => setName(event.target.value)}
      />
      <button type="submit" className="primary" disabled={!name.trim() || rename.isPending}>
        Save
      </button>
      <button type="button" onClick={() => setEditing(false)}>
        Cancel
      </button>
      {rename.isError && <span role="alert">{errorMessage(rename.error)}</span>}
    </form>
  );
}

function PageList({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const pages = usePages(projectId);
  const createPage = useCreatePage(projectId);
  const reorder = useReorderPages(projectId);
  const deletePage = useDeletePage(projectId);
  const [name, setName] = useState("");

  const move = (list: Page[], index: number, offset: -1 | 1) => {
    const ids = list.map((page) => page.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + offset, 0, moved as string);
    reorder.mutate(ids);
  };

  const onCreate = (event: FormEvent) => {
    event.preventDefault();
    createPage.mutate(name.trim(), { onSuccess: () => setName("") });
  };

  const mutationError = createPage.error ?? reorder.error ?? deletePage.error;

  return (
    <section>
      <h2>Pages</h2>
      <QueryState query={pages} what="pages">
        {(list) => (
          <ol className="list">
            {list.map((page, index) => (
              <li key={page.id}>
                <PageName projectId={projectId} page={page} canEdit={canEdit} />
                {canEdit && (
                  <span className="actions">
                    <button
                      type="button"
                      aria-label={`Move ${page.name} up`}
                      disabled={index === 0 || reorder.isPending}
                      onClick={() => move(list, index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${page.name} down`}
                      disabled={index === list.length - 1 || reorder.isPending}
                      onClick={() => move(list, index, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${page.name}`}
                      disabled={list.length === 1 || deletePage.isPending}
                      title={list.length === 1 ? "A project keeps at least one page" : undefined}
                      onClick={() => {
                        if (window.confirm(`Delete page "${page.name}"? Its canvas is lost.`)) {
                          deletePage.mutate(page.id);
                        }
                      }}
                    >
                      Delete
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </QueryState>
      {canEdit && (
        <form className="inline-form" onSubmit={onCreate}>
          <input
            aria-label="New page name"
            placeholder="New page name"
            value={name}
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" disabled={!name.trim() || createPage.isPending}>
            Add page
          </button>
        </form>
      )}
      {mutationError && <p role="alert">{errorMessage(mutationError)}</p>}
    </section>
  );
}

function PageName({
  projectId,
  page,
  canEdit,
}: {
  projectId: string;
  page: Page;
  canEdit: boolean;
}) {
  const rename = useRenamePage(projectId);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(page.name);

  if (!editing) {
    return (
      <span className="row">
        <Link to={`/projects/${projectId}/pages/${page.id}`}>{page.name}</Link>
        {canEdit && (
          <button
            type="button"
            aria-label={`Rename ${page.name}`}
            onClick={() => {
              setName(page.name);
              setEditing(true);
            }}
          >
            Rename
          </button>
        )}
      </span>
    );
  }

  return (
    <form
      className="inline-form"
      onSubmit={(event) => {
        event.preventDefault();
        rename.mutate(
          { pageId: page.id, name: name.trim() },
          { onSuccess: () => setEditing(false) },
        );
      }}
    >
      <input
        aria-label="Page name"
        value={name}
        maxLength={120}
        onChange={(event) => setName(event.target.value)}
      />
      <button type="submit" disabled={!name.trim() || rename.isPending}>
        Save
      </button>
      <button type="button" onClick={() => setEditing(false)}>
        Cancel
      </button>
      {rename.isError && <span role="alert">{errorMessage(rename.error)}</span>}
    </form>
  );
}

// Read-only for now: components are created from canvas elements once the
// canvas exists.
function ComponentRegistry({ projectId }: { projectId: string }) {
  const components = useComponents(projectId);
  return (
    <section>
      <h2>Components</h2>
      <QueryState query={components} what="components">
        {(list) =>
          list.length === 0 ? (
            <p className="muted">
              No components yet. Any canvas element can become a reusable component.
            </p>
          ) : (
            <ul className="list">
              {list.map((component) => (
                <li key={component.id}>{component.name}</li>
              ))}
            </ul>
          )
        }
      </QueryState>
    </section>
  );
}

function DangerZone({ project }: { project: Project }) {
  const deleteProject = useDeleteProject();
  const navigate = useNavigate();
  return (
    <section className="danger">
      <h2>Delete project</h2>
      <p className="muted">Deletes all pages and components for every member.</p>
      <button
        type="button"
        className="danger-button"
        disabled={deleteProject.isPending}
        onClick={() => {
          if (window.confirm(`Delete project "${project.name}" for everyone?`)) {
            deleteProject.mutate(project.id, { onSuccess: () => void navigate("/") });
          }
        }}
      >
        Delete project
      </button>
      {deleteProject.isError && <p role="alert">{errorMessage(deleteProject.error)}</p>}
    </section>
  );
}
