import type { Pool } from "pg";
import { MAX_FILE_PAGES } from "../../shared/project-file.ts";
import { formatDocumentName } from "../documents.ts";
import { StoreError } from "./errors.ts";
import { type Db, lockProject, withTransaction } from "./tx.ts";

export interface PageRecord {
  id: string;
  projectId: string;
  name: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

interface PageRow {
  id: string;
  project_id: string;
  name: string;
  position: number;
  created_at: Date;
  updated_at: Date;
}

const COLUMNS = "id, project_id, name, position, created_at, updated_at";

function toPage(row: PageRow): PageRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    position: row.position,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function listPages(db: Db, projectId: string): Promise<PageRecord[]> {
  const { rows } = await db.query<PageRow>(
    `select ${COLUMNS} from pages where project_id = $1 order by position`,
    [projectId],
  );
  return rows.map(toPage);
}

export async function getPage(db: Db, projectId: string, pageId: string) {
  const { rows } = await db.query<PageRow>(
    `select ${COLUMNS} from pages where id = $1 and project_id = $2`,
    [pageId, projectId],
  );
  return rows[0] ? toPage(rows[0]) : null;
}

// Pages a project may have: as many as a project file holds, so every
// project can be exported and imported again.
export const MAX_PAGES = MAX_FILE_PAGES;

// Appends the page at the end, unless the project has MAX_PAGES already. The
// project lock serializes concurrent creates so they cannot pick the same
// position or overshoot the limit.
export async function createPage(
  pool: Pool,
  projectId: string,
  name: string,
  userId: string,
): Promise<PageRecord> {
  return withTransaction(pool, async (client) => {
    if (!(await lockProject(client, projectId))) {
      throw new StoreError("not_found", "project not found");
    }
    const { rows } = await client.query<PageRow>(
      `insert into pages (project_id, name, position, created_by)
       select $1, $2, (select coalesce(max(position) + 1, 0) from pages where project_id = $1), $3
       where (select count(*) from pages where project_id = $1) < $4
       returning ${COLUMNS}`,
      [projectId, name, userId, MAX_PAGES],
    );
    if (!rows[0]) {
      throw new StoreError("page_limit", `a project can have at most ${MAX_PAGES} pages`);
    }
    return toPage(rows[0]);
  });
}

export async function renamePage(db: Db, projectId: string, pageId: string, name: string) {
  const { rows } = await db.query<PageRow>(
    `update pages set name = $3, updated_at = now()
     where id = $1 and project_id = $2
     returning ${COLUMNS}`,
    [pageId, projectId, name],
  );
  return rows[0] ? toPage(rows[0]) : null;
}

// `ids` must be exactly the project's current pages, in the new order.
export async function reorderPages(
  pool: Pool,
  projectId: string,
  ids: readonly string[],
): Promise<PageRecord[]> {
  return withTransaction(pool, async (client) => {
    if (!(await lockProject(client, projectId))) {
      throw new StoreError("not_found", "project not found");
    }
    const { rows } = await client.query<{ id: string }>(
      "select id from pages where project_id = $1",
      [projectId],
    );
    const current = new Set(rows.map((row) => row.id));
    if (current.size !== ids.length || ids.some((id) => !current.has(id))) {
      throw new StoreError(
        "order_mismatch",
        "ids must list every page of the project exactly once",
      );
    }
    // The unique (project_id, position) constraint is deferred to commit.
    await client.query(
      `update pages p set position = o.ordinality - 1, updated_at = now()
       from unnest($2::uuid[]) with ordinality as o(id, ordinality)
       where p.id = o.id and p.project_id = $1`,
      [projectId, ids],
    );
    return listPages(client, projectId);
  });
}

// Deletes the page and its Yjs document. A project always keeps one page.
// Returns the deleted document name so open collab connections can be closed.
export async function deletePage(pool: Pool, projectId: string, pageId: string): Promise<string> {
  return withTransaction(pool, async (client) => {
    if (!(await lockProject(client, projectId))) {
      throw new StoreError("not_found", "project not found");
    }
    const { rows } = await client.query<{ id: string }>(
      "select id from pages where project_id = $1",
      [projectId],
    );
    if (!rows.some((row) => row.id === pageId)) {
      throw new StoreError("not_found", "page not found");
    }
    if (rows.length === 1) {
      throw new StoreError("last_page", "a project must keep at least one page");
    }
    const documentName = formatDocumentName("page", pageId);
    await client.query("delete from pages where id = $1", [pageId]);
    await client.query("delete from documents where name = $1", [documentName]);
    return documentName;
  });
}
