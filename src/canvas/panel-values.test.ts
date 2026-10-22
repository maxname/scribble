import { describe, expect, it } from "vitest";
import {
  BORDER_WIDTHS,
  listedBorderWidth,
  mixedStyleKeys,
  NO_PROTOCOL,
  OWN_PROTOCOL,
  protocolItems,
  protocolValue,
  textPositionName,
  widthLabel,
} from "./panel-values";
import { DEFAULT_STYLE } from "./style";

describe("mixedStyleKeys", () => {
  it("is empty for one style or none", () => {
    expect(mixedStyleKeys([])).toEqual([]);
    expect(mixedStyleKeys([{ ...DEFAULT_STYLE, fillColor: "#ff0000" }])).toEqual([]);
  });

  it("lists the fields the styles disagree on, in the style's order", () => {
    const a = { ...DEFAULT_STYLE, fillColor: "#fefae8", strokeWidth: 2 };
    const b = { ...DEFAULT_STYLE, fillColor: "#eaf2fd", strokeWidth: 2 };
    const c = { ...DEFAULT_STYLE, fillColor: "#fefae8", strokeWidth: 1.5, bold: true };
    expect(mixedStyleKeys([a, b, c])).toEqual(["strokeWidth", "fillColor", "bold"]);
    expect(mixedStyleKeys([a, { ...a }])).toEqual([]);
  });
});

describe("textPositionName", () => {
  it("names the cell: horizontal, then vertical; the middle alone", () => {
    expect(textPositionName("left", "middle")).toBe("Слева, по центру");
    expect(textPositionName("center", "top")).toBe("По центру, сверху");
    expect(textPositionName("right", "bottom")).toBe("Справа, снизу");
    expect(textPositionName("center", "middle")).toBe("По центру");
  });
});

describe("widthLabel", () => {
  it("writes a decimal comma and px", () => {
    expect(widthLabel(1.5)).toBe("1,5 px");
    expect(widthLabel(2)).toBe("2 px");
    expect(widthLabel(0.333)).toBe("0,33 px");
  });
});

describe("listedBorderWidth", () => {
  it("ticks a listed width, never an unlisted or mixed one", () => {
    expect(BORDER_WIDTHS).toEqual([0.5, 1, 1.5, 2, 3, 4]);
    expect(listedBorderWidth(1.5, false)).toBe(1.5);
    expect(listedBorderWidth(0.5, false)).toBe(0.5);
    expect(listedBorderWidth(2.5, false)).toBeNull();
    expect(listedBorderWidth(2, true)).toBeNull();
  });
});

describe("port protocols", () => {
  it("offers «Нет», the known ones and «Свой…»", () => {
    const items = protocolItems(undefined);
    expect(items[0]).toEqual({ value: NO_PROTOCOL, label: "Нет" });
    expect(items.at(-1)).toEqual({ value: OWN_PROTOCOL, label: "Свой…" });
    expect(items.map((item) => item.value)).toContain("PostgreSQL");
  });

  it("keeps the port's own protocol in the list, right after «Нет»", () => {
    expect(protocolItems("Thrift")[1]).toEqual({ value: "Thrift", label: "Thrift" });
    expect(protocolValue("Thrift")).toBe("Thrift");
  });

  it("matches a known protocol whatever its case", () => {
    expect(protocolValue("postgresql")).toBe("PostgreSQL");
    expect(protocolItems("postgresql").filter((item) => item.label === "PostgreSQL")).toHaveLength(
      1,
    );
    expect(protocolValue(undefined)).toBe(NO_PROTOCOL);
    expect(protocolValue("  ")).toBe(NO_PROTOCOL);
  });
});
