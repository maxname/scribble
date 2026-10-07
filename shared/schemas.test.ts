import { describe, expect, it } from "vitest";
import {
  emailSchema,
  inviteMemberSchema,
  isUuid,
  nameBodySchema,
  nameSchema,
  reorderPagesSchema,
  roleSchema,
  uuidSchema,
} from "./schemas.ts";

const ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const OTHER = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

describe("nameSchema", () => {
  it("trims and accepts 1-120 characters", () => {
    expect(nameSchema.parse("  Board  ")).toBe("Board");
    expect(nameSchema.parse("a".repeat(120))).toHaveLength(120);
  });

  it("counts code points like Postgres char_length", () => {
    expect(nameSchema.parse("😀".repeat(120))).toBe("😀".repeat(120));
    expect(nameSchema.safeParse("😀".repeat(121)).success).toBe(false);
  });

  it.each(["", "   ", "a".repeat(121), 5, null, undefined])("rejects %j", (value) => {
    expect(nameSchema.safeParse(value).success).toBe(false);
  });

  it("uses the API's message", () => {
    const result = nameBodySchema.safeParse({ name: " " });
    expect(result.error?.issues[0]).toMatchObject({
      path: ["name"],
      message: "Название должно содержать от 1 до 120 символов",
    });
  });
});

describe("roleSchema", () => {
  it("accepts the three roles only", () => {
    expect(roleSchema.parse("viewer")).toBe("viewer");
    for (const value of ["admin", "Owner", "", null]) {
      expect(roleSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("emailSchema", () => {
  it("trims plausible addresses", () => {
    expect(emailSchema.parse("  Dev@Scribble.Local ")).toBe("Dev@Scribble.Local");
  });

  it.each(["", "dev", "dev@", "@local", "a b@c.d", `${"a".repeat(250)}@x.io`, 1])(
    "rejects %j",
    (value) => {
      expect(emailSchema.safeParse(value).success).toBe(false);
    },
  );

  it("is used by the invite form/body", () => {
    expect(inviteMemberSchema.parse({ email: "a@b.c", role: "editor" })).toEqual({
      email: "a@b.c",
      role: "editor",
    });
  });
});

describe("uuidSchema", () => {
  it("accepts and lowercases uuids", () => {
    expect(uuidSchema.parse(ID.toUpperCase())).toBe(ID);
    expect(isUuid(ID)).toBe(true);
    expect(isUuid(ID.toUpperCase())).toBe(false);
  });

  it.each(["", "not-a-uuid", `${ID}x`, 1, null])("rejects %j", (value) => {
    expect(uuidSchema.safeParse(value).success).toBe(false);
  });
});

describe("reorderPagesSchema", () => {
  it("accepts distinct uuids", () => {
    expect(reorderPagesSchema.parse({ ids: [ID, OTHER.toUpperCase()] })).toEqual({
      ids: [ID, OTHER],
    });
  });

  it("rejects empty, duplicate and malformed lists, pointing at the bad element", () => {
    expect(reorderPagesSchema.safeParse({ ids: [] }).success).toBe(false);
    expect(reorderPagesSchema.safeParse({ ids: [ID, ID.toUpperCase()] }).success).toBe(false);
    const bad = reorderPagesSchema.safeParse({ ids: [ID, "nope"] });
    expect(bad.error?.issues[0]?.path).toEqual(["ids", 1]);
  });
});
