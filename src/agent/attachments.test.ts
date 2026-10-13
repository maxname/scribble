import { describe, expect, it } from "vitest";
import { drawioText, fitImage, isDrawio, looksBinary, readAttachment } from "./attachments";

const DRAWIO = `<mxfile><diagram name="Схема"><mxGraphModel><root>
<mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="a" value="Nginx" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="120" height="60" as="geometry"/></mxCell>
<mxCell id="b" value="API" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="200" y="0" width="120" height="60" as="geometry"/></mxCell>
<mxCell id="c" value="" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="400" y="0" width="120" height="60" as="geometry"/></mxCell>
<mxCell id="e" value="HTTPS" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel></diagram></mxfile>`;

describe("attachments", () => {
  it("tells draw.io files and binary files", () => {
    expect(isDrawio("a.drawio", "")).toBe(true);
    expect(isDrawio("a.xml", "<mxfile>")).toBe(true);
    expect(isDrawio("pom.xml", "<project>")).toBe(false);
    expect(looksBinary(new Uint8Array([80, 78, 0, 71]))).toBe(true);
    expect(looksBinary(new TextEncoder().encode("services:"))).toBe(false);
  });

  it("turns a draw.io diagram into its blocks and connections", () => {
    expect(drawioText(DRAWIO)).toBe(
      [
        "Схема draw.io (разобрана на блоки и связи).",
        "",
        "Страница «Схема»: блоков 3, связей 1.",
        "Блоки:",
        "- «Nginx»",
        "- «API»",
        "Блоков без подписи: 1.",
        "Связи:",
        "- «Nginx» → «API» подпись «HTTPS»",
      ].join("\n"),
    );
  });

  it("reads text files and refuses binary or empty ones", async () => {
    expect(await readAttachment(new File(["services:\n  api: {}"], "compose.yml"))).toEqual({
      ok: true,
      file: { name: "compose.yml", text: "services:\n  api: {}" },
    });
    expect(await readAttachment(new File([DRAWIO], "arch.drawio"))).toMatchObject({
      ok: true,
      file: { name: "arch.drawio", text: expect.stringContaining("«Nginx» → «API»") },
    });
    expect(await readAttachment(new File([new Uint8Array([1, 0, 2])], "x.png"))).toEqual({
      ok: false,
      error: "«x.png» — не текстовый файл",
    });
    expect(await readAttachment(new File(["  "], "e.txt"))).toEqual({
      ok: false,
      error: "«e.txt» пустой",
    });
  });

  it("scales pictures down to the side the models read best, never up", () => {
    expect(fitImage(3136, 1000)).toEqual({ width: 1568, height: 500 });
    expect(fitImage(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitImage(1000, 4000)).toEqual({ width: 392, height: 1568 });
  });

  it("refuses pictures of other kinds", async () => {
    expect(await readAttachment(new File(["x"], "a.bmp", { type: "image/bmp" }))).toEqual({
      ok: false,
      error: "«a.bmp»: подойдут PNG, JPEG, WebP или GIF",
    });
  });
});
