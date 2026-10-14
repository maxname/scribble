import { describe, expect, it } from "vitest";
import { shortcutKey } from "./shortcuts";

describe("shortcutKey", () => {
  it("takes a Latin layout's letters as they are", () => {
    expect(shortcutKey({ key: "r", code: "KeyR" })).toBe("r");
    expect(shortcutKey({ key: "A", code: "KeyA" })).toBe("a"); // ⇧A
    // AZERTY: the key marked A is where QWERTY has Q.
    expect(shortcutKey({ key: "a", code: "KeyQ" })).toBe("a");
    expect(shortcutKey({ key: "/", code: "Digit7" })).toBe("/"); // German ⇧7
  });

  it("takes the US letter in the same place on another script's layout", () => {
    expect(shortcutKey({ key: "к", code: "KeyR" })).toBe("r");
    expect(shortcutKey({ key: "Ф", code: "KeyA" })).toBe("a"); // ⇧A
    expect(shortcutKey({ key: "я", code: "KeyZ" })).toBe("z"); // ⌘Z
    // ⌥ on macOS turns letters into symbols.
    expect(shortcutKey({ key: "®", code: "KeyR" })).toBe("r");
  });

  it("takes «/» from the US «/» key where a Cyrillic layout has «.»", () => {
    expect(shortcutKey({ key: ".", code: "Slash" })).toBe("/");
    expect(shortcutKey({ key: "-", code: "Slash" })).toBeNull(); // German
  });

  it("leaves other keys alone", () => {
    for (const event of [
      { key: "Enter", code: "Enter" },
      { key: "Escape", code: "Escape" },
      { key: " ", code: "Space" },
      { key: "1", code: "Digit1" },
      { key: ",", code: "KeyM" }, // AZERTY
      { key: "Shift", code: "ShiftLeft" },
    ]) {
      expect(shortcutKey(event)).toBeNull();
    }
  });
});
