import type { Pool, PoolClient } from "pg";

// Stores accept either the pool or a client inside a transaction.
export type Db = Pool | PoolClient;

export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    // A client whose rollback failed is in an unknown state: drop it from the pool.
    client.release(broken);
  }
}

// Row-locks the project so structural changes to it (members, page order,
// capped counts: pages, images) are serialized. Returns false when the
// project does not exist.
export async function lockProject(client: PoolClient, projectId: string): Promise<boolean> {
  const { rowCount } = await client.query("select 1 from projects where id = $1 for update", [
    projectId,
  ]);
  return rowCount === 1;
}
