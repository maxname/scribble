import { deflateSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { imageDataUrl, labelText, parseDrawio, stencilShape } from "./drawio";

const model = `<mxGraphModel><root>
  <mxCell id="0"/><mxCell id="1" parent="0"/>
  <mxCell id="box" value="Контур PROD" style="swimlane;fillColor=#dae8fc;" vertex="1" parent="1">
    <mxGeometry x="100" y="100" width="400" height="200" as="geometry"/>
  </mxCell>
  <mxCell id="db" value="Postgres&lt;br&gt;Pro" style="shape=cylinder3;whiteSpace=wrap;fillColor=#dae8fc;strokeColor=#6c8ebf;" vertex="1" parent="box">
    <mxGeometry x="20" y="40" width="120" height="80" as="geometry"/>
  </mxCell>
  <mxCell id="fn" value="AWS Lambda" style="shape=mxgraph.aws4.lambda;" vertex="1" parent="1">
    <mxGeometry x="600" y="140" width="80" height="80" as="geometry"/>
  </mxCell>
  <mxCell id="logo" value="" style="shape=image;image=data:image/png,iVBORw0KGgo=;" vertex="1" parent="1">
    <mxGeometry x="0" y="0" width="32" height="32" as="geometry"/>
  </mxCell>
  <mxCell id="e1" value="load" style="edgeStyle=orthogonalEdgeStyle;dashed=1;endArrow=classic;" edge="1" parent="1" source="db" target="fn">
    <mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="400" y="180"/></Array></mxGeometry>
  </mxCell>
</root></mxGraphModel>`;

describe("parseDrawio", () => {
  it("reads vertices with absolute positions, containers, edges and pictures", () => {
    const file = parseDrawio(`<mxfile><diagram name="Общая схема">${model}</diagram></mxfile>`);
    if ("error" in file) throw new Error(file.error);
    const [page] = file.pages;
    expect(page?.name).toBe("Общая схема");
    const db = page?.diagram.nodes.find((n) => n.id === "db");
    expect(db).toMatchObject({
      label: "Postgres\nPro",
      shape: "database",
      x: 120,
      y: 140,
      width: 120,
      height: 80,
      fill: "#dae8fc",
      box: "box:box",
    });
    expect(page?.diagram.boxes).toEqual([
      {
        id: "box:box",
        label: "Контур PROD",
        frame: false,
        x: 100,
        y: 100,
        width: 400,
        height: 200,
      },
    ]);
    // The visible container is also a block in its group.
    expect(page?.diagram.nodes.find((n) => n.id === "box")).toMatchObject({
      box: "box:box",
      labelTop: true,
    });
    expect(page?.unknown).toEqual([{ label: "AWS Lambda", shape: "mxgraph.aws4.lambda" }]);
    expect(page?.images).toBe(1);
    expect(page?.diagram.nodes.find((n) => n.id === "logo")?.image).toBe(
      "data:image/png;base64,iVBORw0KGgo=",
    );
    expect(page?.diagram.edges).toEqual([
      {
        from: "db",
        to: "fn",
        label: "load",
        dashed: true,
        endArrow: true,
        points: [{ x: 400, y: 180 }],
      },
    ]);
  });

  it("reads compressed pages", () => {
    const packed = btoa(
      String.fromCharCode(...deflateSync(strToU8(encodeURIComponent(model)), { level: 9 })),
    );
    const file = parseDrawio(
      `<mxfile><diagram name="A">${packed}</diagram><diagram name="B">${model}</diagram></mxfile>`,
    );
    if ("error" in file) throw new Error(file.error);
    expect(file.pages.map((p) => [p.name, p.diagram.nodes.length])).toEqual([
      ["A", 4],
      ["B", 4],
    ]);
  });

  it("refuses what is not a draw.io file", () => {
    expect(parseDrawio("<svg/>")).toEqual({ error: "Это не файл draw.io" });
    expect(labelText("<b>API</b><div>v2</div>")).toBe("API\nv2");
  });
});

describe("imageDataUrl", () => {
  it("restores the base64 marker draw.io drops, for any image type", () => {
    expect(imageDataUrl("data:image/svg+xml,PHN2Zz48L3N2Zz4=")).toBe(
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    );
    expect(imageDataUrl("data:image/jpeg,/9j/4AAQ")).toBe("data:image/jpeg;base64,/9j/4AAQ");
    expect(imageDataUrl("data:image/png;base64,iVBO")).toBe("data:image/png;base64,iVBO");
  });
  it("keeps plain-text SVG and skips links", () => {
    expect(imageDataUrl("data:image/svg+xml,%3Csvg%3E%3C/svg%3E")).toBe(
      "data:image/svg+xml,%3Csvg%3E%3C/svg%3E",
    );
    expect(imageDataUrl("https://example.com/a.png")).toBeUndefined();
  });
});

describe("stencilShape", () => {
  const pack = (xml: string) =>
    btoa(String.fromCharCode(...deflateSync(strToU8(encodeURIComponent(xml)))));
  const path = (body: string) =>
    `<shape strokewidth="inherit"><foreground>${body}<fillstroke/></foreground></shape>`;
  it("sees plain forms drawn as stencils", () => {
    expect(
      stencilShape(
        pack(
          path(
            '<path><move x="0" y="100"/><line x="100" y="100"/><line x="100" y="0"/><line x="0" y="0"/><line x="0" y="100"/></path>',
          ),
        ),
      ),
    ).toBe("rect");
    expect(
      stencilShape(
        pack(
          path(
            '<path><move x="100" y="89.3"/><arc rx="50" ry="10.7" x="0" y="89.3"/><line x="0" y="10.7"/><arc rx="50" ry="10.7" x="100" y="10.7"/><line x="100" y="89.3"/></path><path><move x="0" y="10.7"/><arc rx="50" ry="10.7" x="100" y="10.7"/></path>',
          ),
        ),
      ),
    ).toBe("database");
  });
  it("leaves real drawings and broken data alone", () => {
    expect(
      stencilShape(
        pack(
          path(
            '<path><move x="9.3" y="40"/><line x="8.6" y="40.8"/><arc rx="17" ry="9" x="2" y="48"/></path>',
          ),
        ),
      ),
    ).toBeNull();
    expect(stencilShape("not base64!")).toBeNull();
  });
});
