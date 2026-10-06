import { describe, expect, it } from "vitest";
import { checksum, type MigrationFile, parseMigrationFilename, pickPending } from "./migrator.ts";

function file(version: string, sql = `-- ${version}`): MigrationFile {
  return { version, name: `m${version}`, sql, checksum: checksum(sql) };
}

describe("parseMigrationFilename", () => {
  it("parses NNNN_name.sql", () => {
    expect(parseMigrationFilename("0002_users_projects.sql")).toEqual({
      version: "0002",
      name: "users_projects",
    });
  });

  it.each(["2_users.sql", "0002-users.sql", "0002_Users.sql", "0002_users.txt", "readme.md"])(
    "ignores %s",
    (name) => {
      expect(parseMigrationFilename(name)).toBeNull();
    },
  );
});

describe("checksum", () => {
  it("is stable and content-sensitive", () => {
    expect(checksum("select 1")).toBe(checksum("select 1"));
    expect(checksum("select 1")).not.toBe(checksum("select 2"));
  });
});

describe("pickPending", () => {
  it("returns everything on a fresh database, ordered by version", () => {
    const pending = pickPending([file("0002"), file("0001"), file("0003")], []);
    expect(pending.map((m) => m.version)).toEqual(["0001", "0002", "0003"]);
  });

  it("returns only migrations that were not applied yet", () => {
    const files = [file("0001"), file("0002"), file("0003")];
    const pending = pickPending(files, [
      { version: "0001", checksum: files[0]?.checksum ?? "" },
      { version: "0002", checksum: files[1]?.checksum ?? "" },
    ]);
    expect(pending.map((m) => m.version)).toEqual(["0003"]);
  });

  it("returns nothing when everything is applied", () => {
    const files = [file("0001")];
    expect(pickPending(files, [{ version: "0001", checksum: files[0]?.checksum ?? "" }])).toEqual(
      [],
    );
  });

  it("rejects an applied migration whose file changed", () => {
    expect(() =>
      pickPending(
        [file("0001", "select 1")],
        [{ version: "0001", checksum: checksum("select 2") }],
      ),
    ).toThrow(/modified/);
  });

  it("rejects an applied migration that is missing from disk", () => {
    expect(() => pickPending([], [{ version: "0001", checksum: "x" }])).toThrow(/missing/);
  });

  it("rejects duplicate versions", () => {
    expect(() => pickPending([file("0001"), file("0001", "other")], [])).toThrow(/duplicate/);
  });

  it("rejects a new migration that sorts before an applied one", () => {
    const files = [file("0001"), file("0002"), file("0003")];
    expect(() =>
      pickPending(files, [
        { version: "0001", checksum: files[0]?.checksum ?? "" },
        { version: "0003", checksum: files[2]?.checksum ?? "" },
      ]),
    ).toThrow(/before the latest applied/);
  });
});
