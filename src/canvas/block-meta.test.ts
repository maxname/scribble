import { describe, expect, it } from "vitest";
import {
  badgeCount,
  envTone,
  parseBadges,
  parseReplicas,
  replicaLabel,
  stackDepth,
} from "./block-meta";

describe("replicas", () => {
  it("keeps two or more, a range only when it grows", () => {
    expect(parseReplicas({ count: 1 })).toBeNull();
    expect(parseReplicas({ count: 3, max: 2 })).toEqual({ count: 3 });
    expect(parseReplicas({ count: 2, max: 10 })).toEqual({ count: 2, max: 10 });
    expect(replicaLabel({ count: 3 })).toBe("×3");
    expect(replicaLabel({ count: 2, max: 10 })).toBe("2–10");
    expect(stackDepth({ count: 2 })).toBe(1);
    expect(stackDepth({ count: 2, max: 10 })).toBe(2);
  });
});

describe("badges", () => {
  it("keeps the known ones and colours environments", () => {
    const badges = parseBadges({ version: " v15 ", env: "PROD", critical: true, junk: 1 });
    expect(badges).toEqual({ version: "v15", env: "PROD", critical: true });
    expect(badgeCount(badges)).toBe(3);
    expect(parseBadges({ critical: false })).toBeNull();
    expect(envTone("prod-eu").fill).toBe("#e3f2ea");
    expect(envTone("DEV").fill).toBe("#e6eefb");
  });
});
