import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCreateProject, useProjects } from "../api/queries";
import { errorMessage, QueryState } from "../ui/QueryState";
import { RoleBadge } from "../ui/RoleBadge";

export function ProjectsPage() {
  const projects = useProjects();
  const createProject = useCreateProject();
  const navigate = useNavigate();
  const [name, setName] = useState("");

  const onCreate = (event: FormEvent) => {
    event.preventDefault();
    createProject.mutate(name.trim(), {
      onSuccess: (project) => {
        setName("");
        void navigate(`/projects/${project.id}`);
      },
    });
  };

  return (
    <section>
      <h1>Projects</h1>

      <form className="inline-form" onSubmit={onCreate}>
        <input
          aria-label="New project name"
          placeholder="New project name"
          value={name}
          maxLength={120}
          onChange={(event) => setName(event.target.value)}
        />
        <button
          type="submit"
          className="primary"
          disabled={!name.trim() || createProject.isPending}
        >
          Create project
        </button>
      </form>
      {createProject.isError && <p role="alert">{errorMessage(createProject.error)}</p>}

      <QueryState query={projects} what="projects">
        {(list) =>
          list.length === 0 ? (
            <p className="muted">No projects yet. Create your first one above.</p>
          ) : (
            <ul className="list">
              {list.map((project) => (
                <li key={project.id}>
                  <Link to={`/projects/${project.id}`}>{project.name}</Link>
                  <RoleBadge role={project.role} />
                  <span className="muted">
                    updated {new Date(project.updatedAt).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          )
        }
      </QueryState>
    </section>
  );
}
