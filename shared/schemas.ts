// Request schemas shared by the REST API (server) and the forms (client).
// Server code imports this file by relative path (Node type stripping has no
// path aliases); the client imports it as "@shared/schemas".
import { z } from "zod";

export const ROLES = ["owner", "editor", "viewer"] as const;
export const roleSchema = z.enum(ROLES, { error: "role must be one of owner, editor, viewer" });
export type Role = z.infer<typeof roleSchema>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Canonical ids are lowercase (as Postgres renders them).
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export const uuidSchema = z
  .string({ error: "must be a uuid" })
  .transform((value) => value.toLowerCase())
  .refine(isUuid, "must be a uuid");

export const NAME_MAX = 120;
const NAME_MESSAGE = `name must be 1-${NAME_MAX} characters`;

// Length in code points, to match Postgres char_length (the DB check constraint).
export const nameSchema = z
  .string({ error: "name must be a string" })
  .trim()
  .refine((value) => {
    const length = [...value].length;
    return length >= 1 && length <= NAME_MAX;
  }, NAME_MESSAGE);

export const emailSchema = z
  .string({ error: "email must be a string" })
  .trim()
  .max(254, "email must be a valid email address")
  .regex(/^[^\s@]+@[^\s@]+$/, "email must be a valid email address");

export const nameBodySchema = z.object({ name: nameSchema });
export type NameBody = z.infer<typeof nameBodySchema>;

export const inviteMemberSchema = z.object({ email: emailSchema, role: roleSchema });
export type InviteMember = z.infer<typeof inviteMemberSchema>;

export const updateMemberSchema = z.object({ role: roleSchema });

export const reorderPagesSchema = z.object({
  ids: z
    .array(uuidSchema, { error: "ids must be a non-empty array of uuids" })
    .min(1, "ids must be a non-empty array of uuids")
    .max(1000, "ids must be a non-empty array of uuids")
    .refine((ids) => new Set(ids).size === ids.length, "ids must not contain duplicates"),
});
