import { type DocumentRef, formatDocumentName } from "../documents.ts";
import type { Role } from "../permissions.ts";
import type { Db } from "./tx.ts";

export interface DocumentAccess {
  role: Role;
  projectId: string;
  deleted: boolean;
}

// The caller's access to a page/component document, or null when the document
// does not exist or the caller is not a member of its project. The two cases
// are deliberately indistinguishable to the caller.
export async function getDocumentAccess(
  db: Db,
  ref: DocumentRef,
  userId: string,
): Promise<DocumentAccess | null> {
  const sql =
    ref.kind === "project"
      ? `select m.role, m.project_id, false as deleted
         from project_members m
         where m.project_id = $1 and m.user_id = $2`
      : ref.kind === "page"
        ? `select m.role, p.project_id, false as deleted
         from pages p
         join project_members m on m.project_id = p.project_id and m.user_id = $2
         where p.id = $1`
        : `select m.role, c.project_id, c.deleted_at is not null as deleted
         from components c
         join project_members m on m.project_id = c.project_id and m.user_id = $2
         where c.id = $1`;
  const { rows } = await db.query<{ role: Role; project_id: string; deleted: boolean }>(sql, [
    ref.id,
    userId,
  ]);
  const row = rows[0];
  return row ? { role: row.role, projectId: row.project_id, deleted: row.deleted } : null;
}

// Every Yjs document that belongs to the project (its presence document,
// pages and components, including soft-deleted components).
export async function listProjectDocumentNames(db: Db, projectId: string): Promise<string[]> {
  const { rows } = await db.query<{ kind: "page" | "component" | "project"; id: string }>(
    `select 'project' as kind, id from projects where id = $1
     union all
     select 'page' as kind, id from pages where project_id = $1
     union all
     select 'component' as kind, id from components where project_id = $1`,
    [projectId],
  );
  return rows.map((row) => formatDocumentName(row.kind, row.id));
}
