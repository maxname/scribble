import type { Pool } from "pg";
import type { PagePreview } from "../../shared/preview.ts";
import type { Role } from "../permissions.ts";
import { listProjectDocumentNames } from "./access.ts";
import type { PageRecord } from "./pages.ts";
import { type Db, withTransaction } from "./tx.ts";

export interface ProjectRecord {
  id: string;
  name: string;
  role: Role;
  createdAt: string;
  updatedAt: string;
  // Every page in order with its thumbnail (null: not computed yet), for the
  // card's frame thumbnails.
  pages: ProjectPagePreview[];
  // The frame chosen as the card's cover (null: the first one).
  coverFrameId: string | null;
}

export interface ProjectPagePreview {
  id: string;
  name: string;
  preview: PagePreview | null;
}

interface ProjectRow {
  id: string;
  name: string;
  role: Role;
  created_at: Date;
  updated_at: Date;
  pages?: ProjectPagePreview[] | null;
  cover_frame?: string | null;
}

function toProject(row: ProjectRow): ProjectRecord {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    pages: row.pages ?? [],
    coverFrameId: row.cover_frame ?? null,
  };
}

const SELECT_FOR_MEMBER = `
  select p.id, p.name, m.role, p.created_at, p.updated_at, p.cover_frame,
    (select coalesce(
       json_agg(json_build_object('id', pg.id, 'name', pg.name, 'preview', pg.preview)
         order by pg.position),
       '[]')
     from pages pg where pg.project_id = p.id) as pages
  from projects p
  join project_members m on m.project_id = p.id and m.user_id = $1`;

// Only projects the user is a member of, most recently updated first.
export async function listProjects(db: Db, userId: string): Promise<ProjectRecord[]> {
  const { rows } = await db.query<ProjectRow>(
    `${SELECT_FOR_MEMBER} order by p.updated_at desc, p.name`,
    [userId],
  );
  return rows.map(toProject);
}

// Null when the project does not exist or the user is not a member.
export async function getProject(db: Db, projectId: string, userId: string) {
  const { rows } = await db.query<ProjectRow>(`${SELECT_FOR_MEMBER} where p.id = $2`, [
    userId,
    projectId,
  ]);
  return rows[0] ? toProject(rows[0]) : null;
}

// Creates the project with the creator as owner and a first page.
export async function createProject(
  pool: Pool,
  userId: string,
  name: string,
): Promise<{ project: ProjectRecord; firstPage: PageRecord }> {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<Omit<ProjectRow, "role">>(
      `insert into projects (name, created_by) values ($1, $2)
       returning id, name, created_at, updated_at`,
      [name, userId],
    );
    const project = rows[0] as Omit<ProjectRow, "role">;
    await client.query(
      `insert into project_members (project_id, user_id, role, added_by)
       values ($1, $2, 'owner', $2)`,
      [project.id, userId],
    );
    const page = await client.query<{
      id: string;
      name: string;
      position: number;
      created_at: Date;
      updated_at: Date;
    }>(
      `insert into pages (project_id, name, position, created_by) values ($1, 'Страница 1', 0, $2)
       returning id, name, position, created_at, updated_at`,
      [project.id, userId],
    );
    const first = page.rows[0] as (typeof page.rows)[number];
    return {
      project: toProject({ ...project, role: "owner" }),
      firstPage: {
        id: first.id,
        projectId: project.id,
        name: first.name,
        position: first.position,
        createdAt: first.created_at.toISOString(),
        updatedAt: first.updated_at.toISOString(),
      },
    };
  });
}

export async function setProjectCover(
  db: Db,
  projectId: string,
  frameId: string | null,
): Promise<boolean> {
  const { rowCount } = await db.query("update projects set cover_frame = $2 where id = $1", [
    projectId,
    frameId,
  ]);
  return rowCount === 1;
}

export async function renameProject(db: Db, projectId: string, name: string): Promise<boolean> {
  const { rowCount } = await db.query(
    "update projects set name = $2, updated_at = now() where id = $1",
    [projectId, name],
  );
  return rowCount === 1;
}

// Deletes the project (members, pages and components cascade) and every Yjs
// document that belonged to it. Returns those document names so open collab
// connections can be closed.
export async function deleteProject(pool: Pool, projectId: string): Promise<string[]> {
  return withTransaction(pool, async (client) => {
    const names = await listProjectDocumentNames(client, projectId);
    await client.query("delete from projects where id = $1", [projectId]);
    await client.query("delete from documents where name = any($1::text[])", [names]);
    return names;
  });
}
