import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checksum } from "./db/migrator.ts";
import { runMigrations } from "./migrate.ts";

const FIRST = "create table a ();";
const SECOND = "create table b ();";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "migrations-"));
  await writeFile(path.join(dir, "0001_a.sql"), FIRST);
  await writeFile(path.join(dir, "0002_b.sql"), SECOND);
  await writeFile(path.join(dir, "notes.md"), "ignored");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function fakePool({
  applied = [],
  failOn,
}: {
  applied?: { version: string; checksum: string }[];
  failOn?: string;
} = {}) {
  const log: string[] = [];
  const release = vi.fn();
  const client = {
    release,
    async query(text: string, values?: unknown[]) {
      const sql = text.trim();
      if (sql.startsWith("select version, checksum")) {
        return { rows: applied };
      }
      if (sql.startsWith("insert into schema_migrations")) {
        log.push(`record ${String(values?.[0])}`);
      } else if (sql === "begin" || sql === "commit" || sql === "rollback") {
        log.push(sql);
      } else if (sql.startsWith("create table") && !sql.includes("schema_migrations")) {
        log.push(`run ${sql}`);
        if (sql === failOn) {
          throw new Error("boom");
        }
      } else if (sql.includes("pg_advisory_unlock")) {
        log.push("unlock");
      }
      return { rows: [] };
    },
  };
  return { pool: { connect: async () => client }, log, release };
}

describe("runMigrations", () => {
  it("applies pending migrations in order, each in its own transaction", async () => {
    const { pool, log, release } = fakePool();

    await expect(runMigrations(pool, dir)).resolves.toEqual(["0001", "0002"]);

    expect(log).toEqual([
      "begin",
      `run ${FIRST}`,
      "record 0001",
      "commit",
      "begin",
      `run ${SECOND}`,
      "record 0002",
      "commit",
      "unlock",
    ]);
    expect(release).toHaveBeenCalledOnce();
  });

  it("skips migrations that are already applied", async () => {
    const { pool, log } = fakePool({ applied: [{ version: "0001", checksum: checksum(FIRST) }] });

    await expect(runMigrations(pool, dir)).resolves.toEqual(["0002"]);
    expect(log).not.toContain(`run ${FIRST}`);
  });

  it("does nothing when the database is up to date", async () => {
    const { pool, log } = fakePool({
      applied: [
        { version: "0001", checksum: checksum(FIRST) },
        { version: "0002", checksum: checksum(SECOND) },
      ],
    });

    await expect(runMigrations(pool, dir)).resolves.toEqual([]);
    expect(log).toEqual(["unlock"]);
  });

  it("rolls back and stops at the first failing migration", async () => {
    const { pool, log, release } = fakePool({ failOn: FIRST });

    await expect(runMigrations(pool, dir)).rejects.toThrow(/0001_a failed/);

    expect(log).toEqual(["begin", `run ${FIRST}`, "rollback", "unlock"]);
    expect(release).toHaveBeenCalledOnce();
  });

  it("refuses to run when an applied migration was edited", async () => {
    const { pool, release } = fakePool({ applied: [{ version: "0001", checksum: "stale" }] });

    await expect(runMigrations(pool, dir)).rejects.toThrow(/modified/);
    expect(release).toHaveBeenCalledOnce();
  });
});
