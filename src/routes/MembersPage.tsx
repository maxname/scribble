import { type FormEvent, useState } from "react";
import { useAuth } from "react-oidc-context";
import { Link, useNavigate, useParams } from "react-router";
import {
  useAddMember,
  useMembers,
  useProject,
  useRemoveMember,
  useUpdateMember,
} from "../api/queries";
import type { Project, Role } from "../api/types";
import { errorMessage, QueryState } from "../ui/QueryState";
import { RoleBadge } from "../ui/RoleBadge";

const ROLES: Role[] = ["owner", "editor", "viewer"];

export function MembersPage() {
  const { projectId = "" } = useParams();
  const project = useProject(projectId);
  return (
    <QueryState query={project} what="project">
      {(data) => <MembersView project={data} />}
    </QueryState>
  );
}

function MembersView({ project }: { project: Project }) {
  const members = useMembers(project.id);
  const update = useUpdateMember(project.id);
  const remove = useRemoveMember(project.id);
  const navigate = useNavigate();
  const myId = useAuth().user?.profile.sub;
  const isOwner = project.role === "owner";

  const mutationError = update.error ?? remove.error;

  return (
    <section>
      <p>
        <Link to={`/projects/${project.id}`}>← {project.name}</Link>
      </p>
      <h1>Members</h1>
      {!isOwner && <p className="muted">Only owners can invite people or change roles.</p>}

      <QueryState query={members} what="members">
        {(list) => (
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((member) => {
                const isMe = member.userId === myId;
                return (
                  <tr key={member.userId}>
                    <td>
                      {member.name}
                      {isMe && <span className="muted"> (you)</span>}
                    </td>
                    <td>{member.email}</td>
                    <td>
                      {isOwner ? (
                        <select
                          aria-label={`Role of ${member.name}`}
                          value={member.role}
                          disabled={update.isPending}
                          onChange={(event) =>
                            update.mutate({
                              userId: member.userId,
                              role: event.target.value as Role,
                            })
                          }
                        >
                          {ROLES.map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <RoleBadge role={member.role} />
                      )}
                    </td>
                    <td>
                      {(isOwner || isMe) && (
                        <button
                          type="button"
                          disabled={remove.isPending}
                          onClick={() => {
                            const question = isMe
                              ? `Leave "${project.name}"?`
                              : `Remove ${member.name} from "${project.name}"?`;
                            if (window.confirm(question)) {
                              remove.mutate(member.userId, {
                                onSuccess: () => {
                                  if (isMe) {
                                    void navigate("/");
                                  }
                                },
                              });
                            }
                          }}
                        >
                          {isMe ? "Leave" : "Remove"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </QueryState>
      {mutationError && <p role="alert">{errorMessage(mutationError)}</p>}

      {isOwner && <InviteForm projectId={project.id} />}
    </section>
  );
}

function InviteForm({ projectId }: { projectId: string }) {
  const add = useAddMember(projectId);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("editor");

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    add.mutate({ email: email.trim(), role }, { onSuccess: () => setEmail("") });
  };

  return (
    <form className="inline-form" onSubmit={onSubmit}>
      <h2 className="sr-only">Invite</h2>
      <input
        type="email"
        aria-label="Email of a registered user"
        placeholder="Email of a registered user"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <select
        aria-label="Role"
        value={role}
        onChange={(event) => setRole(event.target.value as Role)}
      >
        {ROLES.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <button type="submit" className="primary" disabled={!email.trim() || add.isPending}>
        Invite
      </button>
      {add.isError && <span role="alert">{errorMessage(add.error)}</span>}
    </form>
  );
}
