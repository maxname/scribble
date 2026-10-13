import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  type Action,
  can,
  canWriteDocument,
  checkMemberChange,
  isRole,
  type Member,
  mayRemoveMember,
  type Role,
} from "./permissions.ts";

// The full expected matrix, written out so any change to permissions is a
// deliberate, reviewed edit of this table.
const EXPECTED: Record<Action, Record<Role, boolean>> = {
  "project:read": { owner: true, editor: true, viewer: true },
  "project:rename": { owner: true, editor: false, viewer: false },
  "project:delete": { owner: true, editor: false, viewer: false },
  "project:cover": { owner: true, editor: true, viewer: false },
  "project:export": { owner: true, editor: true, viewer: true },
  "member:list": { owner: true, editor: true, viewer: true },
  "member:add": { owner: true, editor: false, viewer: false },
  "member:update": { owner: true, editor: false, viewer: false },
  "member:remove": { owner: true, editor: false, viewer: false },
  "page:read": { owner: true, editor: true, viewer: true },
  "page:create": { owner: true, editor: true, viewer: false },
  "page:rename": { owner: true, editor: true, viewer: false },
  "page:reorder": { owner: true, editor: true, viewer: false },
  "page:delete": { owner: true, editor: true, viewer: false },
  "page:edit": { owner: true, editor: true, viewer: false },
  "component:read": { owner: true, editor: true, viewer: true },
  "component:create": { owner: true, editor: true, viewer: false },
  "component:rename": { owner: true, editor: true, viewer: false },
  "component:delete": { owner: true, editor: true, viewer: false },
  "component:edit": { owner: true, editor: true, viewer: false },
  "preset:read": { owner: true, editor: true, viewer: true },
  "preset:create": { owner: true, editor: true, viewer: false },
  "preset:delete": { owner: true, editor: true, viewer: false },
  "color:read": { owner: true, editor: true, viewer: true },
  "color:create": { owner: true, editor: true, viewer: false },
  "color:delete": { owner: true, editor: true, viewer: false },
  "asset:read": { owner: true, editor: true, viewer: true },
  "asset:create": { owner: true, editor: true, viewer: false },
  "asset:delete": { owner: true, editor: true, viewer: false },
  "agent:ask": { owner: true, editor: true, viewer: true },
};

describe("can", () => {
  it("covers exactly the expected actions", () => {
    expect([...ACTIONS].sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  for (const action of Object.keys(EXPECTED) as Action[]) {
    for (const role of ["owner", "editor", "viewer"] as const) {
      it(`${role} ${EXPECTED[action][role] ? "may" : "may not"} ${action}`, () => {
        expect(can(role, action)).toBe(EXPECTED[action][role]);
      });
    }
  }

  it("denies everything to non-members", () => {
    for (const action of ACTIONS) {
      expect(can(null, action)).toBe(false);
    }
  });
});

describe("isRole", () => {
  it("accepts the three roles only", () => {
    expect(["owner", "editor", "viewer"].every(isRole)).toBe(true);
    expect([undefined, null, "", "admin", "Owner", 1].some(isRole)).toBe(false);
  });
});

describe("canWriteDocument", () => {
  it("lets owners and editors write pages and components", () => {
    for (const kind of ["page", "component"] as const) {
      expect(canWriteDocument("owner", kind)).toBe(true);
      expect(canWriteDocument("editor", kind)).toBe(true);
    }
  });

  it("makes viewers and non-members read-only", () => {
    expect(canWriteDocument("viewer", "page")).toBe(false);
    expect(canWriteDocument("viewer", "component")).toBe(false);
    expect(canWriteDocument(null, "page")).toBe(false);
  });

  it("keeps the project presence document read-only for everyone", () => {
    expect(canWriteDocument("owner", "project")).toBe(false);
    expect(canWriteDocument("editor", "project")).toBe(false);
  });

  it("freezes a deleted component for everyone", () => {
    expect(canWriteDocument("owner", "component", { deleted: true })).toBe(false);
  });
});

describe("mayRemoveMember", () => {
  it("lets owners remove anyone", () => {
    expect(mayRemoveMember({ id: "o", role: "owner" }, "someone")).toBe(true);
  });

  it("lets any member remove themselves", () => {
    expect(mayRemoveMember({ id: "v", role: "viewer" }, "v")).toBe(true);
    expect(mayRemoveMember({ id: "e", role: "editor" }, "e")).toBe(true);
  });

  it("does not let editors or viewers remove others", () => {
    expect(mayRemoveMember({ id: "e", role: "editor" }, "v")).toBe(false);
    expect(mayRemoveMember({ id: "v", role: "viewer" }, "e")).toBe(false);
  });

  it("denies non-members", () => {
    expect(mayRemoveMember({ id: "x", role: null }, "x")).toBe(false);
  });
});

describe("checkMemberChange", () => {
  const soleOwner: Member[] = [
    { userId: "o1", role: "owner" },
    { userId: "e1", role: "editor" },
    { userId: "v1", role: "viewer" },
  ];
  const twoOwners: Member[] = [...soleOwner, { userId: "o2", role: "owner" }];

  it("adds a new member", () => {
    expect(checkMemberChange(soleOwner, { type: "add", userId: "n", role: "viewer" })).toBeNull();
  });

  it("rejects adding an existing member", () => {
    expect(checkMemberChange(soleOwner, { type: "add", userId: "e1", role: "viewer" })).toBe(
      "already_member",
    );
  });

  it("rejects changes to non-members", () => {
    expect(checkMemberChange(soleOwner, { type: "update", userId: "x", role: "editor" })).toBe(
      "not_member",
    );
    expect(checkMemberChange(soleOwner, { type: "remove", userId: "x" })).toBe("not_member");
  });

  it("changes and removes non-owners freely", () => {
    expect(
      checkMemberChange(soleOwner, { type: "update", userId: "v1", role: "owner" }),
    ).toBeNull();
    expect(
      checkMemberChange(soleOwner, { type: "update", userId: "e1", role: "viewer" }),
    ).toBeNull();
    expect(checkMemberChange(soleOwner, { type: "remove", userId: "e1" })).toBeNull();
  });

  it("never leaves a project without an owner", () => {
    expect(checkMemberChange(soleOwner, { type: "update", userId: "o1", role: "editor" })).toBe(
      "last_owner",
    );
    expect(checkMemberChange(soleOwner, { type: "remove", userId: "o1" })).toBe("last_owner");
  });

  it("allows an owner to step down while another owner remains", () => {
    expect(
      checkMemberChange(twoOwners, { type: "update", userId: "o1", role: "viewer" }),
    ).toBeNull();
    expect(checkMemberChange(twoOwners, { type: "remove", userId: "o2" })).toBeNull();
  });

  it("treats re-assigning owner to the sole owner as a no-op", () => {
    expect(
      checkMemberChange(soleOwner, { type: "update", userId: "o1", role: "owner" }),
    ).toBeNull();
  });
});
