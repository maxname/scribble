// Replicas and badges on a block (pure, the design's sheet 12): a service
// running as several instances is one block drawn as a stack with a counter
// («×3», or «2–10» when it scales automatically); up to three badges on its
// top edge say its version, environment, criticality and owner.

export interface Replicas {
  // How many (2 or more); with `max`, the least of an autoscaled range.
  count: number;
  max?: number;
}

export interface BlockBadges {
  version?: string;
  env?: string;
  critical?: true;
  owner?: { id: string; name: string };
}

export const MAX_BADGES = 3;
export const MAX_REPLICAS = 999;

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

export function parseReplicas(value: unknown): Replicas | null {
  if (typeof value !== "object" || value === null) return null;
  const { count, max } = value as { count?: unknown; max?: unknown };
  if (typeof count !== "number" || !Number.isInteger(count) || count < 2) return null;
  const least = Math.min(count, MAX_REPLICAS);
  const most =
    typeof max === "number" && Number.isInteger(max) && max > least
      ? Math.min(max, MAX_REPLICAS)
      : undefined;
  return { count: least, ...(most && { max: most }) };
}

export function parseBadges(value: unknown): BlockBadges | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const owner = raw.owner as { id?: unknown; name?: unknown } | undefined;
  const badges: BlockBadges = {
    ...(text(raw.version, 24) && { version: text(raw.version, 24) }),
    ...(text(raw.env, 24) && { env: text(raw.env, 24) }),
    ...(raw.critical === true && { critical: true as const }),
    ...(owner &&
      typeof owner.id === "string" &&
      typeof owner.name === "string" && {
        owner: { id: owner.id, name: owner.name.slice(0, 120) },
      }),
  };
  return badgeCount(badges) > 0 ? badges : null;
}

export function badgeCount(badges: BlockBadges | null | undefined): number {
  if (!badges) return 0;
  return [badges.version, badges.env, badges.critical, badges.owner].filter(Boolean).length;
}

// The counter: «×3», or «2–10» for a range.
export function replicaLabel(replicas: Replicas): string {
  return replicas.max ? `${replicas.count}–${replicas.max}` : `×${replicas.count}`;
}

// How many copies are drawn behind: one for two, two for three or more.
export function stackDepth(replicas: Replicas): number {
  return replicas.count >= 3 || replicas.max ? 2 : 1;
}

export interface BadgeTone {
  fill: string;
  text: string;
  ring?: string;
}

// An environment's colours: production green, development blue, test and
// stage yellow, anything else grey.
export function envTone(env: string): BadgeTone {
  const name = env.toLowerCase();
  if (/prod|прод/.test(name)) return { fill: "#e3f2ea", text: "#14532d", ring: "#6fb08c" };
  if (/dev|разраб/.test(name)) return { fill: "#e6eefb", text: "#1e3a6e", ring: "#7fa0da" };
  if (/test|stag|uat|тест|пред/.test(name))
    return { fill: "#fcf3d2", text: "#5c4500", ring: "#d2ae3c" };
  return { fill: "#f2efed", text: "#3b3430", ring: "#a8a09b" };
}

export const CRITICAL_TONE: BadgeTone = { fill: "#fdebdd", text: "#7c3a0e", ring: "#e39a62" };
export const VERSION_TONE: BadgeTone = { fill: "#28211d", text: "#ffffff" };
