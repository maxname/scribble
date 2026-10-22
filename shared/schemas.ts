// Request schemas shared by the REST API (server) and the forms (client).
// Server code imports this file by relative path (Node type stripping has no
// path aliases); the client imports it as "@shared/schemas".
import { z } from "zod";

export const ROLES = ["owner", "editor", "viewer"] as const;
export const roleSchema = z.enum(ROLES, {
  error: "Роль должна быть одной из: владелец, редактор, читатель",
});
export type Role = z.infer<typeof roleSchema>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Canonical ids are lowercase (as Postgres renders them).
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export const uuidSchema = z
  .string({ error: "Должен быть UUID" })
  .transform((value) => value.toLowerCase())
  .refine(isUuid, "Должен быть UUID");

export const NAME_MAX = 120;
const NAME_MESSAGE = `Название должно содержать от 1 до ${NAME_MAX} символов`;

// Length in code points, to match Postgres char_length (the DB check constraint).
export const nameSchema = z
  .string({ error: "Название должно быть строкой" })
  .trim()
  .refine((value) => {
    const length = [...value].length;
    return length >= 1 && length <= NAME_MAX;
  }, NAME_MESSAGE);

export const emailSchema = z
  .string({ error: "Email должен быть строкой" })
  .trim()
  .max(254, "Введите корректный email")
  .regex(/^[^\s@]+@[^\s@]+$/, "Введите корректный email");

export const nameBodySchema = z.object({ name: nameSchema });

// The frame shown first on a project's card; null goes back to the first one.
export const coverBodySchema = z.object({
  frameId: z.string().min(1).max(64).nullable(),
});
export type NameBody = z.infer<typeof nameBodySchema>;

export const inviteMemberSchema = z.object({ email: emailSchema, role: roleSchema });
export type InviteMember = z.infer<typeof inviteMemberSchema>;

export const updateMemberSchema = z.object({ role: roleSchema });

export const reorderPagesSchema = z.object({
  ids: z
    .array(uuidSchema, { error: "ids: нужен непустой массив UUID" })
    .min(1, "ids: нужен непустой массив UUID")
    .max(1000, "ids: нужен непустой массив UUID")
    .refine((ids) => new Set(ids).size === ids.length, "ids: значения не должны повторяться"),
});

// --- canvas styles (node styles and project style presets) ---

// "double": two thin parallel lines (replication).
export const STROKE_STYLES = [
  "solid",
  "dashed",
  "dotted",
  "longdash",
  "dashdot",
  "double",
  "none",
] as const;
export const FILL_STYLES = ["none", "solid", "gradient", "hatch", "crosshatch", "dots"] as const;
export const GRADIENT_DIRECTIONS = ["south", "north", "east", "west"] as const;
export const ARROW_HEADS = ["none", "arrow", "triangle", "circle", "diamond"] as const;
// Lines: «Прямая» — a free polyline (manual bends), «Ломаная» — an automatic
// right-angle route, «Кривая» — a smooth curve through the bends.
export const ROUTINGS = ["straight", "orthogonal", "curved"] as const;
// 0,5 px: the thinnest border the block panel's width list offers.
export const MIN_STROKE_WIDTH = 0.5;
export const MAX_STROKE_WIDTH = 16;
export const MAX_RADIUS = 64;
export const FONT_FAMILIES = ["sans", "mono", "serif"] as const;
export const TEXT_ALIGNS = ["left", "center", "right"] as const;
export const VERTICAL_ALIGNS = ["top", "middle", "bottom"] as const;
export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 96;
// Line height (× the font size) and the space after each paragraph (world px).
export const MIN_LINE_HEIGHT = 1;
export const MAX_LINE_HEIGHT = 3;
export const MAX_PARAGRAPH_SPACING = 100;
// Icons inside shapes (images from the project library): size in world px and
// the corner their row starts from (it runs inwards along the edge).
export const ICON_SIZES = [16, 24, 32] as const;
// Any whole size in this range can be set by hand (the icon's own settings).
export const ICON_SIZE_MIN = 12;
export const ICON_SIZE_MAX = 64;
// Where a shape's icons sit: a corner, the middle of a side, or the centre
// (the name stays "corner": corners came first and are stored that way).
export const ICON_CORNERS = [
  "bottom-right",
  "bottom-left",
  "top-right",
  "top-left",
  "top",
  "bottom",
  "left",
  "right",
  "center",
] as const;
// Icons run in a row or stack in a column from that position.
export const ICON_FLOWS = ["row", "column"] as const;

// "ink"/"paper" are the canvas' black and white; "auto" (gradients only) is
// derived from the fill; #rrggbbaa adds transparency.
export const colorSchema = z
  .string({ error: "Цвет должен быть строкой" })
  .regex(
    /^(ink|paper|#[0-9a-f]{6}([0-9a-f]{2})?)$/i,
    "Цвет должен быть ink, paper, #rrggbb или #rrggbbaa",
  );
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
  routing: z.enum(ROUTINGS),
  fontFamily: z.enum(FONT_FAMILIES),
  fontSize: z.number().min(MIN_FONT_SIZE).max(MAX_FONT_SIZE),
  bold: z.boolean(),
  italic: z.boolean(),
  underline: z.boolean(),
  textColor: colorSchema,
  textAlign: z.enum(TEXT_ALIGNS),
  verticalAlign: z.enum(VERTICAL_ALIGNS),
  // Optional: presets saved before these existed lack them.
  lineHeight: z.number().min(MIN_LINE_HEIGHT).max(MAX_LINE_HEIGHT).optional(),
  paragraphSpacing: z.number().min(0).max(MAX_PARAGRAPH_SPACING).optional(),
  iconSize: z.number().int().min(ICON_SIZE_MIN).max(ICON_SIZE_MAX).optional(),
  iconCorner: z.enum(ICON_CORNERS).optional(),
  iconFlow: z.enum(ICON_FLOWS).optional(),
});
export type NodeStyleInput = z.infer<typeof nodeStyleSchema>;

export const createPresetSchema = z.object({ name: nameSchema, style: nodeStyleSchema });

// An uploaded image's name (its file name, shown in the library).
export const assetNameSchema = nameSchema;
export type CreatePreset = z.infer<typeof createPresetSchema>;

// A project colour: a fixed colour, optionally with transparency.
export const createColorSchema = z.object({
  color: z
    .string({ error: "Цвет должен быть строкой" })
    .regex(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i, "Цвет должен быть #rrggbb или #rrggbbaa"),
});
export type CreateColor = z.infer<typeof createColorSchema>;

// A question to the editor's agent: the conversation so far (ending with the
// user's message), the files attached to its messages (as text) and what is
// selected on the page.
export const MAX_AGENT_MESSAGES = 40;
export const MAX_AGENT_MESSAGE = 20_000;
export const MAX_AGENT_ATTACHMENT = 100_000;
export const MAX_AGENT_ATTACHMENTS = 5;
// All attached text in one request (≈ 90k tokens).
export const MAX_AGENT_ATTACHED = 300_000;

// A picture (a screenshot, an exported diagram), scaled down in the browser:
// base64 of PNG, JPEG, WebP or GIF.
export const AGENT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const MAX_AGENT_IMAGE = 2_000_000;
export const MAX_AGENT_IMAGES = 6;
// The long side a picture is scaled down to (what the models read at full
// detail); the server refuses bigger ones, so what a picture may cost is
// bounded by its size (server/agent/cost.ts).
export const MAX_AGENT_IMAGE_SIDE = 1568;

const attachmentName = z.string().trim().min(1).max(200);
const textAttachment = z.object({
  name: attachmentName,
  text: z.string().max(MAX_AGENT_ATTACHMENT, "Файл слишком большой"),
});
const imageAttachment = (kept: boolean) =>
  z.object({
    name: attachmentName,
    image: z.object({
      mime: z.enum(AGENT_IMAGE_TYPES),
      // Saved conversations keep only their newest pictures (older: "").
      data: z
        .string()
        .min(kept ? 1 : 0)
        .max(MAX_AGENT_IMAGE, "Картинка слишком большая")
        .regex(/^[A-Za-z0-9+/]*={0,2}$/, "Картинка повреждена"),
    }),
  });

export const agentAttachmentSchema = z.union([textAttachment, imageAttachment(true)]);
export type AgentTextAttachment = z.infer<typeof textAttachment>;
export type AgentImageAttachment = z.infer<ReturnType<typeof imageAttachment>>;
export type AgentAttachment = AgentTextAttachment | AgentImageAttachment;

export const isImageAttachment = (file: AgentAttachment): file is AgentImageAttachment =>
  "image" in file;

const attachmentsSchema = (kept: boolean) =>
  z
    .array(z.union([textAttachment, imageAttachment(kept)]))
    .max(MAX_AGENT_ATTACHMENTS, `Не больше ${MAX_AGENT_ATTACHMENTS} файлов в сообщении`);

type Attached = readonly { attachments?: readonly AgentAttachment[] }[];
const attachedLength = (messages: Attached) =>
  messages.reduce(
    (sum, message) =>
      sum +
      (message.attachments ?? []).reduce(
        (n, file) => n + (isImageAttachment(file) ? 0 : file.text.length),
        0,
      ),
    0,
  );
const imageCount = (messages: Attached) =>
  messages.reduce(
    (sum, message) => sum + (message.attachments ?? []).filter(isImageAttachment).length,
    0,
  );

export const agentRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z
          .string()
          .trim()
          .min(1, "Пустое сообщение")
          .max(MAX_AGENT_MESSAGE, "Слишком длинное сообщение"),
        attachments: attachmentsSchema(true).optional(),
      }),
    )
    .min(1)
    .max(MAX_AGENT_MESSAGES, "Слишком длинный диалог — начните новый")
    .refine(
      (messages) => messages.at(-1)?.role === "user",
      "Последним должно быть сообщение пользователя",
    )
    .refine(
      (messages) => attachedLength(messages) <= MAX_AGENT_ATTACHED,
      "Вложения слишком большие — начните новый диалог или прикрепите меньше",
    )
    .refine(
      (messages) => imageCount(messages) <= MAX_AGENT_IMAGES,
      `Не больше ${MAX_AGENT_IMAGES} картинок в диалоге`,
    ),
  selection: z.array(z.string().max(100)).max(5000).default([]),
});
export type AgentRequest = z.infer<typeof agentRequestSchema>;

// A conversation saved to the project's history (the agent panel's «История
// диалогов»): the messages as the panel keeps them; proposals are checked
// again when a conversation is opened. The server merges them into what it
// has (server/agent/history.ts: what was said stays, authors and times are
// its own) and works out the list's outcome itself.
export const MAX_SAVED_AGENT_MESSAGES = 100;
export const MAX_SAVED_AGENT_ATTACHED = MAX_AGENT_ATTACHED * 2;
export const agentConversationSchema = z.object({
  title: z.string().trim().max(200),
  // The revision the save is based on (0: a new conversation); another
  // one stored meanwhile is a conflict.
  revision: z.number().int().min(0).default(0),
  messages: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        role: z.enum(["user", "assistant"]),
        text: z.string().max(MAX_AGENT_MESSAGE * 3),
        // Who asked, and when (ms): the history is the project's.
        author: z.object({ id: z.string().max(200), name: z.string().max(200) }).optional(),
        at: z.number().optional(),
        selected: z.number().int().min(0).max(100_000).optional(),
        error: z.string().max(500).optional(),
        attachments: attachmentsSchema(false).optional(),
        // {edits, ids, skipped, schema — the page schema the edits were
        // made for}: kept as the client has it, checked again when opened
        // (src/agent/edits.ts restoreProposal).
        proposal: z.unknown().optional(),
        decision: z
          .enum(["pending", "applied", "partial", "rolledback", "rejected", "dropped"])
          .optional(),
        rolledBack: z.array(z.number().int().min(0).max(1000)).max(1000).optional(),
        rollback: z.object({ by: z.string().max(200), at: z.string().max(40) }).optional(),
        touched: z.array(z.string().max(100)).max(2000).optional(),
        startedAt: z.number().optional(),
        finishedAt: z.number().optional(),
      }),
    )
    .max(MAX_SAVED_AGENT_MESSAGES)
    .refine(
      (messages) => attachedLength(messages) <= MAX_SAVED_AGENT_ATTACHED,
      "Вложения слишком большие",
    )
    .refine(
      (messages) =>
        messages
          .flatMap((message) => message.attachments ?? [])
          .filter((file) => isImageAttachment(file) && file.image.data).length <= MAX_AGENT_IMAGES,
      "Слишком много картинок",
    ),
});
export type AgentConversation = z.infer<typeof agentConversationSchema>;
