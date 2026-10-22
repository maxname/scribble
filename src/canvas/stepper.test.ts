import { describe, expect, it } from "vitest";
import { fitNumber, typedNumber } from "./stepper";

describe("typedNumber", () => {
  it("commits a typed 0", () => {
    // «Между абзацами» at 8, typed 0, Enter: 0, not 8.
    expect(typedNumber("0", 8, { min: 0, max: 64 })).toBe(0);
    expect(typedNumber("0,0", 8, { min: 0, max: 64, decimals: 1 })).toBe(0);
  });

  it("keeps the previous value for an empty or unreadable draft", () => {
    expect(typedNumber("", 8, { min: 0, max: 64 })).toBe(8);
    expect(typedNumber("  ", 8, { min: 0, max: 64 })).toBe(8);
    expect(typedNumber(",", 8, { min: 0, max: 64 })).toBe(8);
    expect(typedNumber("1.2.3", 8, { min: 0, max: 64 })).toBe(8);
    expect(typedNumber("—", 8, { min: 0, max: 64 })).toBe(8);
  });

  it("reads a comma, rounds to the decimals and clamps", () => {
    expect(typedNumber("1,26", 1, { min: 0.5, max: 3, decimals: 1 })).toBe(1.3);
    expect(typedNumber("0", 14, { min: 8, max: 96 })).toBe(8);
    expect(typedNumber("500", 14, { min: 8, max: 96 })).toBe(96);
  });
});

describe("fitNumber", () => {
  it("rounds and clamps", () => {
    expect(fitNumber(2.6, { min: 0, max: 10 })).toBe(3);
    expect(fitNumber(-1, { min: 0, max: 10 })).toBe(0);
    expect(fitNumber(1.25, { min: 0, max: 10, decimals: 2 })).toBe(1.25);
  });
});
