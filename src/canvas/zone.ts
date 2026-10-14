// Security zones (pure, the design's sheet 12): a dashed boundary with a
// tag — the Internet, a DMZ, the internal network — that shows where trust
// ends, not where things are placed: it may cross contours. Where a line
// crosses a zone's boundary it gets a lock with its protocol (TLS, mTLS).
import type { Box, Point } from "./geometry";

export const ZONE_KINDS = ["internet", "dmz", "internal"] as const;
export type ZoneKind = (typeof ZONE_KINDS)[number];

export const ZONE_INFO: Record<
  ZoneKind,
  { name: string; short: string; border: string; fill: string; text: string; icon: string }
> = {
  internet: {
    name: "Интернет",
    short: "Интернет",
    border: "#a8a09b",
    fill: "#f7f5f4",
    text: "#3b3430",
    // A globe.
    icon: "M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
  },
  dmz: {
    name: "DMZ",
    short: "DMZ",
    border: "#de8a84",
    fill: "#fdf3f2",
    text: "#7f1d1d",
    // A shield.
    icon: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  },
  internal: {
    name: "Внутренний контур",
    short: "Внутр.",
    border: "#7fa0da",
    fill: "#f4f7fd",
    text: "#1e3a6e",
    icon: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  },
};

export interface ZoneSettings {
  kind: ZoneKind;
  // Locks where lines cross the boundary (default on).
  locks?: false;
}

export function parseZone(value: unknown): ZoneSettings {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return {
    kind: (ZONE_KINDS as readonly unknown[]).includes(raw.kind)
      ? (raw.kind as ZoneKind)
      : "internal",
    ...(raw.locks === false && { locks: false as const }),
  };
}

// Where a path crosses a box's edge (each segment's entries and exits).
export function boundaryCrossings(path: readonly Point[], box: Box): Point[] {
  const left = box.x;
  const right = box.x + box.width;
  const top = box.y;
  const bottom = box.y + box.height;
  const points: Point[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    const hits: { t: number; p: Point }[] = [];
    const check = (t: number) => {
      if (t <= 0 || t >= 1) return;
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const inX = p.x >= left - 0.5 && p.x <= right + 0.5;
      const inY = p.y >= top - 0.5 && p.y <= bottom + 0.5;
      if (inX && inY) hits.push({ t, p });
    };
    if (b.x !== a.x) {
      check((left - a.x) / (b.x - a.x));
      check((right - a.x) / (b.x - a.x));
    }
    if (b.y !== a.y) {
      check((top - a.y) / (b.y - a.y));
      check((bottom - a.y) / (b.y - a.y));
    }
    hits.sort((m, n) => m.t - n.t);
    for (const hit of hits) {
      if (!points.some((p) => Math.hypot(p.x - hit.p.x, p.y - hit.p.y) < 1)) points.push(hit.p);
    }
  }
  return points;
}

// A lock's protocol, from the line's label (mTLS, TLS for https/ssl/tls),
// else from the port it ends on, else TLS.
export function lockLabel(text: string, protocol?: string): string {
  const words = `${text} ${protocol ?? ""}`;
  if (/mtls/i.test(words)) return "mTLS";
  if (/tls|https|ssl/i.test(words)) return "TLS";
  const own = (protocol ?? text).trim().split("\n")[0]?.trim();
  return own && own.length <= 8 ? own : "TLS";
}
