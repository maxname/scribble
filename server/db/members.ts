import type { Pool } from "pg";
import { checkMemberChange, type MemberChange, type Role } from "../permissions.ts";
import { StoreError } from "./errors.ts";
import { type Db, lockProject, withTransaction } from "./tx.ts";

export interface MemberRecord {
  userId: string;
  name: string;
  email: string;
  role: Role;
}

const SELECT_MEMBERS = `
  select m.user_id as "userId", u.name, u.email, m.role
  from project_members m
  join users u on u.id = m.user_id
  where m.project_id = $1`;

// Null when the user is not a member (or the project does not exist).
export async function getProjectRole(db: Db, projectId: string, userId: string) {
  const { rows } = await db.query<{ role: Role }>(
    "select role from project_members where project_id = $1 and user_id = $2",
    [projectId, userId],
  );
  return rows[0]?.role ?? null;
}

export async function listMembers(db: Db, projectId: string): Promise<MemberRecord[]> {
  const { rows } = await db.query<MemberRecord>(
    `${SELECT_MEMBERS}
     order by case m.role when 'owner' then 0 when 'editor' then 1 else 2 end, lower(u.name)`,
    [projectId],
  );
  return rows;
}

// Adds, re-roles or removes a member. The project row is locked first so that
// concurrent changes see each other and the "keep one owner" check holds.
// Returns the member after the change, or null when they were removed.
export async function changeMember(
  pool: Pool,
  projectId: string,
  change: MemberChange,
  actorId: string,
): Promise<MemberRecord | null> {
  return withTransaction(pool, async (client) => {
    if (!(await lockProject(client, projectId))) {
      throw new StoreError("not_found", "project not found");
    }
    const { rows: members } = await client.query<{ userId: string; role: Role }>(
      `select user_id as "userId", role from project_members where project_id = $1`,
      [projectId],
    );
    const error = checkMemberChange(members, change);
    if (error) {
      throw new StoreError(error);
    }

    if (change.type === "add") {
      await client.query(
        `insert into project_members (project_id, user_id, role, added_by)
         values ($1, $2, $3, $4)`,
        [projectId, change.userId, change.role, actorId],
      );
    } else if (change.type === "update") {
      await client.query(
        "update project_members set role = $3 where project_id = $1 and user_id = $2",
        [projectId, change.userId, change.role],
      );
    } else {
      await client.query("delete from project_members where project_id = $1 and user_id = $2", [
        projectId,
        change.userId,
      ]);
      return null;
    }

    const { rows } = await client.query<MemberRecord>(`${SELECT_MEMBERS} and m.user_id = $2`, [
      projectId,
      change.userId,
    ]);
    return rows[0] ?? null;
  });
}
