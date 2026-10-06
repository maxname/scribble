import type { AuthUser } from "../auth.ts";
import { isUniqueViolation, StoreError } from "./errors.ts";
import type { Db } from "./tx.ts";

export interface UserRecord {
  id: string;
  name: string;
  email: string;
}

// Called on every authenticated API request. Writes only when the profile
// changed or the last-seen timestamp is stale, so most requests are read-only.
export async function upsertUser(db: Db, user: AuthUser): Promise<void> {
  try {
    await db.query(
      `insert into users (id, name, email) values ($1, $2, $3)
       on conflict (id) do update
         set name = excluded.name, email = excluded.email, last_seen_at = now()
         where users.name is distinct from excluded.name
            or users.email is distinct from excluded.email
            or users.last_seen_at < now() - interval '5 minutes'`,
      [user.id, user.name, user.email],
    );
  } catch (error) {
    if (isUniqueViolation(error, "users_email_lower_key")) {
      throw new StoreError("email_taken", "email is already used by another account");
    }
    throw error;
  }
}

export async function findUserByEmail(db: Db, email: string): Promise<UserRecord | null> {
  const { rows } = await db.query<UserRecord>(
    "select id, name, email from users where lower(email) = lower($1)",
    [email],
  );
  return rows[0] ?? null;
}
