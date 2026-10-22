import type { Pool } from "pg";
import { componentMaster } from "../../shared/component-master.ts";
import type { RawNode } from "../../shared/preview.ts";
import { stateNodes } from "../page-doc.ts";
import { StoreError } from "./errors.ts";
import { type Db, lockProject, withTransaction } from "./tx.ts";

export interface ComponentRecord {
  id: string;
  projectId: string;
  name: string;
  // The master's block as plain node JSON (shared/component-master.ts);
  // null while its document holds none (or before it was computed).
  master: RawNode | null;
  createdAt: string;
  updatedAt: string;
}

interface ComponentRow {
  id: string;
  project_id: string;
  name: string;
  master: RawNode | null;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = "id, project_id, name, master, created_at, updated_at";

function toComponent(row: ComponentRow): ComponentRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    master: row.master ?? null,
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

// Saves the master derived from a component document as it is stored
// (server/storage.ts); JSON null marks «computed, no block».
export async function saveComponentMaster(
  db: Pick<Pool, "query">,
  componentId: string,
  master: RawNode | null,
): Promise<void> {
  await db.query("update components set master = $2::jsonb where id = $1", [
    componentId,
    JSON.stringify(master),
  ]);
}

// Computes the masters never computed (SQL null: components made before
// masters were kept) from their stored documents, a batch of ids at a time
// and one document at a time, in id order. Run in the background at startup
// (index.ts), as backfillPreviews; a master stored meanwhile is not
// overwritten.
export async function backfillMasters(pool: Pool, batch = 200): Promise<number> {
  let total = 0;
  let after = "00000000-0000-0000-0000-000000000000";
  for (;;) {
    const { rows } = await pool.query<{ id: string }>(
      `select c.id from components c
       where c.master is null and c.id > $1
         and exists (select 1 from documents d where d.name = 'component:' || c.id)
       order by c.id
       limit $2`,
      [after, batch],
    );
    for (const { id } of rows) {
      const stored = await pool.query<{ data: Buffer }>(
        "select data from documents where name = $1",
        [`component:${id}`],
      );
      const data = stored.rows[0]?.data;
      if (!data) continue;
      let master: RawNode | null = null;
      try {
        master = componentMaster(stateNodes(data));
      } catch {
        // An undecodable document has no master.
      }
      const updated = await pool.query(
        "update components set master = $2::jsonb where id = $1 and master is null",
        [id, JSON.stringify(master)],
      );
      total += updated.rowCount ?? 0;
    }
    const last = rows.at(-1);
    if (!last || rows.length < batch) return total;
    after = last.id;
  }
}
