import type { Pool } from "pg";
import { StoreError } from "./errors.ts";
import { type Db, lockProject, withTransaction } from "./tx.ts";

export interface ComponentRecord {
  id: string;
  projectId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

interface ComponentRow {
  id: string;
  project_id: string;
  name: string;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = "id, project_id, name, created_at, updated_at";

function toComponent(row: ComponentRow): ComponentRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

// The registry lists live components only; soft-deleted masters stay in the
// table so existing instances keep resolving.
export async function listComponents(db: Db, projectId: string): Promise<ComponentRecord[]> {
  const { rows } = await db.query<ComponentRow>(
    `select ${COLUMNS} from components
     where project_id = $1 and deleted_at is null
     order by lower(name), created_at`,
    [projectId],
  );
  return rows.map(toComponent);
}

// Components a project may have, soft-deleted ones included: they stay
// stored (with their documents) so instances keep resolving.
export const MAX_COMPONENTS = 500;

// Adds the component unless the project has MAX_COMPONENTS already. The
// project lock serializes concurrent creates, so they cannot all see the
// last place free and overshoot the limit together.
export async function createComponent(
  pool: Pool,
  projectId: string,
  name: string,
  userId: string,
): Promise<ComponentRecord> {
  return withTransaction(pool, async (client) => {
    if (!(await lockProject(client, projectId))) {
      throw new StoreError("not_found", "project not found");
    }
    const { rows } = await client.query<ComponentRow>(
      `insert into components (project_id, name, created_by)
       select $1, $2, $3
       where (select count(*) from components where project_id = $1) < $4
       returning ${COLUMNS}`,
      [projectId, name, userId, MAX_COMPONENTS],
    );
    if (!rows[0]) {
      throw new StoreError(
        "component_limit",
        `a project can have at most ${MAX_COMPONENTS} components, deleted ones included`,
        { limit: MAX_COMPONENTS },
      );
    }
    return toComponent(rows[0]);
  });
}

export async function renameComponent(
  db: Db,
  projectId: string,
  componentId: string,
  name: string,
) {
  const { rows } = await db.query<ComponentRow>(
    `update components set name = $3, updated_at = now()
     where id = $1 and project_id = $2 and deleted_at is null
     returning ${COLUMNS}`,
    [componentId, projectId, name],
  );
  return rows[0] ? toComponent(rows[0]) : null;
}

// Soft delete. Returns false when the component does not exist (or is already deleted).
export async function deleteComponent(
  db: Db,
  projectId: string,
  componentId: string,
): Promise<boolean> {
  const { rowCount } = await db.query(
    `update components set deleted_at = now(), updated_at = now()
     where id = $1 and project_id = $2 and deleted_at is null`,
    [componentId, projectId],
  );
  return rowCount === 1;
}
