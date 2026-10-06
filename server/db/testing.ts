import { randomBytes } from "node:crypto";
import pg from "pg";
import { loadConfig } from "../config.ts";
import { runMigrations } from "../migrate.ts";

export interface TestDatabase {
  pool: pg.Pool;
  drop(): Promise<void>;
}

async function admin<T>(url: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// Creates a throwaway, fully migrated database next to the dev one (same
// server and credentials as DATABASE_URL / docker compose). For *.db.test.ts.
export async function createTestDatabase(): Promise<TestDatabase> {
  const baseUrl = loadConfig(process.env).databaseUrl;
  const name = `scribble_test_${randomBytes(4).toString("hex")}`;
  await admin(baseUrl, (client) => client.query(`create database ${name}`));

  const url = new URL(baseUrl);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString() });
  await runMigrations(pool);

  return {
    pool,
    async drop() {
      await pool.end();
      await admin(baseUrl, (client) =>
        client.query(`drop database if exists ${name} with (force)`),
      );
    },
  };
}
