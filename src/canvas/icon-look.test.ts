import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addNode, readNodes, updateNode } from "./doc";
import { badgeOutline, glyphBox, parseIconLook, parseIconLooks } from "./icon-look";
import { hasCyrillic, parseSearch, sizedSvg, suggestions } from "./iconify";
import { imageTone } from "./image-tone";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

describe("icon looks", () => {
  it("parses a look, clamping the scale and dropping bad colours", () => {
    expect(parseIconLook({ badge: "circle", fill: "#017cee", color: "nope", scale: 300 })).toEqual({
      badge: "circle",
      fill: "#017cee",
      scale: 100,
    });
    expect(parseIconLook({ badge: "star" })).toBeNull();
    expect(parseIconLook({ badge: "none" })).toEqual({ badge: "none", scale: 60 });
  });

  it("keeps looks only for the block's icons, and not plain ones", () => {
    const looks = parseIconLooks(
      {
        [A]: { badge: "rounded", scale: 60 },
        [B]: { badge: "none", scale: 60 },
        "not-a-uuid": { badge: "circle", scale: 60 },
      },
      [A, B],
    );
    expect(looks).toEqual({ [A]: { badge: "rounded", scale: 60 } });
    expect(parseIconLooks({ [A]: { badge: "circle", scale: 60 } }, [B])).toEqual({});
  });

  it("are stored with the node and follow its icons", () => {
    const doc = new Y.Doc();
    addNode(
      doc,
      {
        type: "rect",
        x: 0,
        y: 0,
        width: 96,
        height: 64,
        icons: [A],
        iconLooks: { [A]: { badge: "circle", fill: "#1e3a6e", color: "#ffffff", scale: 60 } },
      },
      "r",
    );
    expect(readNodes(doc)[0]).toMatchObject({
      iconLooks: { [A]: { badge: "circle", fill: "#1e3a6e", color: "#ffffff", scale: 60 } },
    });
    updateNode(doc, "r", { icons: [B] });
    expect(readNodes(doc)[0]).not.toHaveProperty("iconLooks");
  });

  it("draws badges in the icon's box and the glyph a share of it", () => {
    const box = { x: 0, y: 0, width: 24, height: 24 };
    expect(badgeOutline("none", box)).toBeNull();
    expect(badgeOutline("diamond", box)).toEqual([
      { x: 12, y: 0 },
      { x: 24, y: 12 },
      { x: 12, y: 24 },
      { x: 0, y: 12 },
    ]);
    const circle = badgeOutline("circle", box) ?? [];
    for (const p of circle) {
      expect(Math.hypot(p.x - 12, p.y - 12)).toBeCloseTo(12);
    }
    expect(glyphBox({ badge: "circle", scale: 50 }, box)).toEqual({
      x: 6,
      y: 6,
      width: 12,
      height: 12,
    });
    expect(glyphBox({ badge: "none", scale: 50 }, box)).toEqual(box);
  });
});

describe("iconify", () => {
  it("reads search results with their sets", () => {
    const result = parseSearch({
      icons: ["logos:postgresql", "bad id", "mdi:database"],
      collections: {
        logos: { name: "SVG Logos", license: { title: "CC0" }, palette: true },
        mdi: { name: "Material Design Icons", license: { title: "Apache 2.0" }, palette: false },
      },
    });
    expect(result.icons).toEqual(["logos:postgresql", "mdi:database"]);
    expect(result.sets.logos).toEqual({ name: "SVG Logos", license: "CC0", palette: true });
    expect(result.sets.mdi?.palette).toBe(false);
  });

  it("suggests other common words from the found names", () => {
    expect(
      suggestions("postgres", [
        "logos:postgresql",
        "devicon:postgresql",
        "devicon:postgresql-wordmark",
        "mdi:database",
        "carbon:database-postgresql",
        "mdi:elephant",
      ]),
    ).toEqual(["postgresql", "database", "elephant"]);
  });

  it("gives em-sized SVGs a pixel size from their viewBox", () => {
    expect(
      sizedSvg(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 12">',
      ),
    ).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="64" viewBox="0 0 24 12">');
  });

  it("notices Cyrillic queries", () => {
    expect(hasCyrillic("база")).toBe(true);
    expect(hasCyrillic("postgres")).toBe(false);
  });
});

describe("image tone", () => {
  const pixels = (...colors: [number, number, number, number][]) =>
    new Uint8ClampedArray(colors.flat());

  it("tells single-colour images from coloured ones", () => {
    expect(imageTone(pixels([0, 0, 0, 255], [10, 10, 10, 255], [255, 0, 0, 0]))).toEqual({
      mono: true,
      main: null,
    });
    const logo = imageTone(
      pixels([1, 124, 238, 255], [1, 124, 238, 255], [255, 255, 255, 255], [0, 0, 0, 255]),
    );
    expect(logo.mono).toBe(false);
    expect(logo.main).toBe("#0878e8");
  });
});
