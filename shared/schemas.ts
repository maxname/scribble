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

// --- canvas styles (node styles and project style presets) ---

export const STROKE_STYLES = ["solid", "dashed", "dotted", "longdash", "dashdot", "none"] as const;
export const FILL_STYLES = ["none", "solid", "gradient", "hatch", "crosshatch", "dots"] as const;
export const GRADIENT_DIRECTIONS = ["south", "north", "east", "west"] as const;
export const ARROW_HEADS = ["none", "arrow", "triangle", "circle", "diamond"] as const;
export const MIN_STROKE_WIDTH = 1;
export const MAX_STROKE_WIDTH = 16;
export const MAX_RADIUS = 64;
export const FONT_FAMILIES = ["sans", "mono", "serif"] as const;
export const TEXT_ALIGNS = ["left", "center", "right"] as const;
export const VERTICAL_ALIGNS = ["top", "middle", "bottom"] as const;
export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 96;

// "ink"/"paper" follow the theme; "auto" (gradients only) is derived from the fill.
export const colorSchema = z
  .string({ error: "color must be a string" })
  .regex(/^(ink|paper|#[0-9a-f]{6})$/i, "color must be ink, paper or #rrggbb");
export const gradientColorSchema = z.union([z.literal("auto"), colorSchema]);

export const nodeStyleSchema = z.object({
  strokeColor: colorSchema,
  strokeWidth: z.number().min(MIN_STROKE_WIDTH).max(MAX_STROKE_WIDTH),
  strokeStyle: z.enum(STROKE_STYLES),
  fillColor: colorSchema,
  fillStyle: z.enum(FILL_STYLES),
  gradientColor: gradientColorSchema,
  gradientDirection: z.enum(GRADIENT_DIRECTIONS),
  radius: z.number().min(0).max(MAX_RADIUS),
  shadow: z.boolean(),
  startArrow: z.enum(ARROW_HEADS),
  endArrow: z.enum(ARROW_HEADS),
  fontFamily: z.enum(FONT_FAMILIES),
  fontSize: z.number().min(MIN_FONT_SIZE).max(MAX_FONT_SIZE),
  bold: z.boolean(),
  italic: z.boolean(),
  underline: z.boolean(),
  textColor: colorSchema,
  textAlign: z.enum(TEXT_ALIGNS),
  verticalAlign: z.enum(VERTICAL_ALIGNS),
});
export type NodeStyleInput = z.infer<typeof nodeStyleSchema>;

export const createPresetSchema = z.object({ name: nameSchema, style: nodeStyleSchema });
export type CreatePreset = z.infer<typeof createPresetSchema>;
