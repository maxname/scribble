import { createHash } from "node:crypto";

export interface MigrationFile {
  version: string;
  name: string;
  sql: string;
  checksum: string;
}

export interface AppliedMigration {
  version: string;
  checksum: string;
}

const FILENAME = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export function checksum(sql: string): string {
  return createHash("sha256").update(sql).digest("hex");
}

// "0002_users_projects.sql" -> { version: "0002", name: "users_projects" }
export function parseMigrationFilename(filename: string): { version: string; name: string } | null {
  const match = FILENAME.exec(filename);
  if (!match) {
    return null;
  }
  return { version: match[1] as string, name: match[2] as string };
}

// Returns the migrations that still have to run, in version order.
// History must stay linear and immutable, so anything else is an error:
// a changed or missing applied file, a duplicate version, or a new file
// that sorts before one that was already applied.
export function pickPending(
  files: readonly MigrationFile[],
  applied: readonly AppliedMigration[],
): MigrationFile[] {
  const sorted = [...files].sort((a, b) => a.version.localeCompare(b.version));

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]?.version === sorted[i - 1]?.version) {
      throw new Error(`duplicate migration version ${sorted[i]?.version}`);
    }
  }

  const byVersion = new Map(sorted.map((file) => [file.version, file]));
  for (const done of applied) {
    const file = byVersion.get(done.version);
    if (!file) {
      throw new Error(`applied migration ${done.version} is missing from disk`);
    }
    if (file.checksum !== done.checksum) {
      throw new Error(`migration ${done.version} was modified after it was applied`);
    }
  }

  const appliedVersions = new Set(applied.map((done) => done.version));
  const latestApplied = [...appliedVersions].sort().at(-1);
  const pending = sorted.filter((file) => !appliedVersions.has(file.version));

  const outOfOrder = pending.find(
    (file) => latestApplied !== undefined && file.version < latestApplied,
  );
  if (outOfOrder) {
    throw new Error(
      `migration ${outOfOrder.version} sorts before the latest applied migration ${latestApplied}`,
    );
  }

  return pending;
}
