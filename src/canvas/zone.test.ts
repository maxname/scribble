import { describe, expect, it } from "vitest";
import { boundaryCrossings, lockLabel, parseZone } from "./zone";

describe("parseZone", () => {
  it("falls back to the internal network", () => {
    expect(parseZone(null)).toEqual({ kind: "internal" });
    expect(parseZone({ kind: "moon" })).toEqual({ kind: "internal" });
  });

  it("keeps a kind and locks off", () => {
    expect(parseZone({ kind: "dmz", locks: false })).toEqual({ kind: "dmz", locks: false });
    expect(parseZone({ kind: "internet", locks: true })).toEqual({ kind: "internet" });
  });
});

describe("boundaryCrossings", () => {
  const box = { x: 0, y: 0, width: 100, height: 100 };

  it("finds where a line goes in and out", () => {
    expect(
      boundaryCrossings(
        [
          { x: -50, y: 50 },
          { x: 150, y: 50 },
        ],
        box,
      ),
    ).toEqual([
      { x: 0, y: 50 },
      { x: 100, y: 50 },
    ]);
  });

  it("follows bends and ignores lines that stay on one side", () => {
    expect(
      boundaryCrossings(
        [
          { x: 50, y: 50 },
          { x: 50, y: 150 },
          { x: 200, y: 150 },
        ],
        box,
      ),
    ).toEqual([{ x: 50, y: 100 }]);
    expect(
      boundaryCrossings(
        [
          { x: 10, y: 10 },
          { x: 90, y: 90 },
        ],
        box,
      ),
    ).toEqual([]);
  });
});

describe("boundary vertices", () => {
  const box = { x: 0, y: 0, width: 100, height: 100 };
  it("marks an exact route vertex once and ignores a tangent corner", () => {
    expect(
      boundaryCrossings(
        [
          { x: -20, y: 50 },
          { x: 0, y: 50 },
          { x: 50, y: 50 },
        ],
        box,
      ),
    ).toEqual([{ x: 0, y: 50 }]);
    expect(
      boundaryCrossings(
        [
          { x: -20, y: 20 },
          { x: 0, y: 0 },
          { x: 20, y: -20 },
        ],
        box,
      ),
    ).toEqual([]);
  });
});

describe("lockLabel", () => {
  it("reads the protocol from the label or the port", () => {
    expect(lockLabel("HTTPS")).toBe("TLS");
    expect(lockLabel("gRPC · mTLS")).toBe("mTLS");
    expect(lockLabel("", "SQL")).toBe("SQL");
    expect(lockLabel("")).toBe("TLS");
    expect(lockLabel("очень длинная подпись")).toBe("TLS");
  });
});
