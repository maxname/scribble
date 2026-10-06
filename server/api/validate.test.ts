import { describe, expect, it } from "vitest";
import {
  parseEmail,
  parseIdList,
  parseName,
  parseRole,
  parseUuid,
  readObject,
  ValidationError,
} from "./validate.ts";

const ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const OTHER = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

function fieldOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof ValidationError) {
      return error.field;
    }
    throw error;
  }
  throw new Error("expected a ValidationError");
}

describe("readObject", () => {
  it("accepts plain objects", () => {
    expect(readObject({ a: 1 })).toEqual({ a: 1 });
  });

  it.each([null, undefined, "x", 1, [], true])("rejects %j", (body) => {
    expect(fieldOf(() => readObject(body))).toBe("body");
  });
});

describe("parseName", () => {
  it("trims and accepts 1-120 characters", () => {
    expect(parseName("  Board  ")).toBe("Board");
    expect(parseName("a".repeat(120))).toHaveLength(120);
  });

  it("counts code points like Postgres char_length", () => {
    expect(parseName("😀".repeat(120))).toBe("😀".repeat(120));
    expect(() => parseName("😀".repeat(121))).toThrow(ValidationError);
  });

  it.each(["", "   ", "a".repeat(121), 5, null, undefined, ["x"]])("rejects %j", (value) => {
    expect(fieldOf(() => parseName(value))).toBe("name");
  });

  it("reports the given field", () => {
    expect(fieldOf(() => parseName("", "title"))).toBe("title");
  });
});

describe("parseRole", () => {
  it("accepts the three roles", () => {
    expect(parseRole("owner")).toBe("owner");
    expect(parseRole("editor")).toBe("editor");
    expect(parseRole("viewer")).toBe("viewer");
  });

  it.each(["admin", "Owner", "", null, 1])("rejects %j", (value) => {
    expect(fieldOf(() => parseRole(value))).toBe("role");
  });
});

describe("parseEmail", () => {
  it("trims and accepts plausible addresses", () => {
    expect(parseEmail("  Dev@Scribble.Local ")).toBe("Dev@Scribble.Local");
  });

  it.each(["", "dev", "dev@", "@local", "a b@c.d", `${"a".repeat(250)}@x.io`, 1, null])(
    "rejects %j",
    (value) => {
      expect(fieldOf(() => parseEmail(value))).toBe("email");
    },
  );
});

describe("parseUuid", () => {
  it("accepts and lowercases uuids", () => {
    expect(parseUuid(ID)).toBe(ID);
    expect(parseUuid(ID.toUpperCase())).toBe(ID);
  });

  it.each(["", "not-a-uuid", `${ID}x`, 1, null])("rejects %j", (value) => {
    expect(fieldOf(() => parseUuid(value, "pageId"))).toBe("pageId");
  });
});

describe("parseIdList", () => {
  it("accepts a list of distinct uuids", () => {
    expect(parseIdList([ID, OTHER.toUpperCase()])).toEqual([ID, OTHER]);
  });

  it("rejects empty, non-array and duplicate lists", () => {
    expect(fieldOf(() => parseIdList([]))).toBe("ids");
    expect(fieldOf(() => parseIdList("x"))).toBe("ids");
    expect(fieldOf(() => parseIdList([ID, ID.toUpperCase()]))).toBe("ids");
  });

  it("points at the bad element", () => {
    expect(fieldOf(() => parseIdList([ID, "nope"]))).toBe("ids[1]");
  });
});
