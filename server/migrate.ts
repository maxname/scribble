import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { loadConfig } from "./config.ts";
import {
  type AppliedMigration,
  checksum,
  type MigrationFile,
  parseMigrationFilename,
  pickPending,
} from "./db/migrator.ts";

export const migrationsDir = path.join(import.meta.dirname, "migrations");

// Arbitrary constant: serializes concurrent runners (e.g. several server instances starting).
const ADVISORY_LOCK_ID = 7_431_902_001;

interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

interface Connectable {
  connect(): Promise<Queryable & { release(): void }>;
}

export async function loadMigrationFiles(dir: string): Promise<MigrationFile[]> {
  const files: MigrationFile[] = [];
  for (const filename of await readdir(dir)) {
    const parsed = parseMigrationFilename(filename);
    if (!parsed) {
      continue;
    }
    const sql = await readFile(path.join(dir, filename), "utf8");
    files.push({ ...parsed, sql, checksum: checksum(sql) });
  }
  return files.sort((a, b) => a.version.localeCompare(b.version));
}

// Applies pending migrations, each in its own transaction. Returns the applied versions.
export async function runMigrations(pool: Connectable, dir = migrationsDir): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [ADVISORY_LOCK_ID]);
    await client.query(
      `create table if not exists schema_migrations (
         version text primary key,
         name text not null,
         checksum text not null,
         applied_at timestamptz not null default now()
       )`,
    );

    const { rows } = await client.query("select version, checksum from schema_migrations");
    const pending = pickPending(await loadMigrationFiles(dir), rows as AppliedMigration[]);

    for (const migration of pending) {
      await client.query("begin");
      try {
        await client.query(migration.sql);
        await client.query(
          "insert into schema_migrations (version, name, checksum) values ($1, $2, $3)",
          [migration.version, migration.name, migration.checksum],
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw new Error(`migration ${migration.version}_${migration.name} failed`, {
          cause: error,
        });
      }
    }
    return pending.map((migration) => migration.version);
  } finally {
    await client.query("select pg_advisory_unlock($1)", [ADVISORY_LOCK_ID]).catch(() => {});
    client.release();
  }
}

// `pnpm migrate`
if (import.meta.main) {
  const pool = new pg.Pool({ connectionString: loadConfig(process.env).databaseUrl });
  try {
    const applied = await runMigrations(pool);
    console.log(applied.length > 0 ? `applied: ${applied.join(", ")}` : "database is up to date");
  } finally {
    await pool.end();
  }
}
