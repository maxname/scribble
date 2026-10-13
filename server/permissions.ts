import type { DocumentKind } from "./documents.ts";

export const ROLES = ["owner", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export type Action =
  | "project:read"
  | "project:rename"
  | "project:delete"
  | "project:cover"
  | "project:export"
  | "member:list"
  | "member:add"
  | "member:update"
  | "member:remove"
  | "page:read"
  | "page:create"
  | "page:rename"
  | "page:reorder"
  | "page:delete"
  | "page:edit"
  | "component:read"
  | "component:create"
  | "component:rename"
  | "component:delete"
  | "component:edit"
  | "preset:read"
  | "preset:create"
  | "preset:delete"
  | "color:read"
  | "color:create"
  | "color:delete"
  | "asset:read"
  | "asset:create"
  | "asset:delete"
  | "agent:ask";

const EVERYONE: readonly Role[] = ["owner", "editor", "viewer"];
const EDITORS: readonly Role[] = ["owner", "editor"];
const OWNERS: readonly Role[] = ["owner"];

// Viewers read; editors also change pages, components, style presets and the
// image library; owners also manage
// the project itself and its members.
const MATRIX: Record<Action, readonly Role[]> = {
  "project:read": EVERYONE,
  "project:rename": OWNERS,
  "project:delete": OWNERS,
  // The card's cover is part of the content: whoever edits pages picks it.
  "project:cover": EDITORS,
  // Anyone who can see the project may take a copy of it.
  "project:export": EVERYONE,
  "member:list": EVERYONE,
  "member:add": OWNERS,
  "member:update": OWNERS,
  "member:remove": OWNERS,
  "page:read": EVERYONE,
  "page:create": EDITORS,
  "page:rename": EDITORS,
  "page:reorder": EDITORS,
  "page:delete": EDITORS,
  "page:edit": EDITORS,
  "component:read": EVERYONE,
  "component:create": EDITORS,
  "component:rename": EDITORS,
  "component:delete": EDITORS,
  "component:edit": EDITORS,
  "preset:read": EVERYONE,
  "preset:create": EDITORS,
  "preset:delete": EDITORS,
  "color:read": EVERYONE,
  "color:create": EDITORS,
  "color:delete": EDITORS,
  "asset:read": EVERYONE,
  "asset:create": EDITORS,
  "asset:delete": EDITORS,
  // The agent only reads the page for now, so anyone who sees it may ask.
  "agent:ask": EVERYONE,
};

export const ACTIONS = Object.keys(MATRIX) as Action[];

// `null` means "not a member of the project".
export function can(role: Role | null, action: Action): boolean {
  return role !== null && MATRIX[action].includes(role);
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

// Whether a collab connection to a page/component document may write.
// A soft-deleted component master is frozen for everyone.
export function canWriteDocument(
  role: Role | null,
  kind: DocumentKind,
  { deleted = false }: { deleted?: boolean } = {},
): boolean {
  // The project document is presence only: nobody writes it.
  if (kind === "project") {
    return false;
  }
  return !deleted && can(role, kind === "page" ? "page:edit" : "component:edit");
}

// Owners may remove anyone; every member may remove themselves (leave).
export function mayRemoveMember(actor: { id: string; role: Role | null }, targetUserId: string) {
  return actor.role !== null && (actor.id === targetUserId || can(actor.role, "member:remove"));
}

export interface Member {
  userId: string;
  role: Role;
}

export type MemberChange =
  | { type: "add"; userId: string; role: Role }
  | { type: "update"; userId: string; role: Role }
  | { type: "remove"; userId: string };

export type MemberChangeError = "already_member" | "not_member" | "last_owner";

// Validates a membership change against the current members of a project.
// The invariant: a project always keeps at least one owner. Callers must load
// `members` inside the same transaction that applies the change (with the
// project row locked) so concurrent changes cannot both pass this check.
export function checkMemberChange(
  members: readonly Member[],
  change: MemberChange,
): MemberChangeError | null {
  const target = members.find((member) => member.userId === change.userId);

  if (change.type === "add") {
    return target ? "already_member" : null;
  }
  if (!target) {
    return "not_member";
  }

  const losesOwnership =
    target.role === "owner" && (change.type === "remove" || change.role !== "owner");
  if (losesOwnership && members.filter((member) => member.role === "owner").length === 1) {
    return "last_owner";
  }
  return null;
}
