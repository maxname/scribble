import { describe, expect, it } from "vitest";
import { formatDocumentName, isUuid, parseDocumentName } from "./documents.ts";

const ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";

describe("parseDocumentName", () => {
  it("parses page and component documents", () => {
    expect(parseDocumentName(`page:${ID}`)).toEqual({ kind: "page", id: ID });
    expect(parseDocumentName(`component:${ID}`)).toEqual({ kind: "component", id: ID });
    expect(parseDocumentName(`project:${ID}`)).toEqual({ kind: "project", id: ID });
  });

  it.each([
    "shared-note",
    "",
    ID,
    `page:`,
    `page:not-a-uuid`,
    `page:${ID.toUpperCase()}`,
    `Page:${ID}`,
    `project:x`,
    `projects:${ID}`,
    `page:${ID}:extra`,
    ` page:${ID}`,
    `page:${ID} `,
  ])("rejects %j", (name) => {
    expect(parseDocumentName(name)).toBeNull();
  });

  it("round-trips with formatDocumentName", () => {
    const name = formatDocumentName("component", ID);
    expect(name).toBe(`component:${ID}`);
    expect(parseDocumentName(name)).toEqual({ kind: "component", id: ID });
  });
});

describe("isUuid", () => {
  it("accepts canonical lowercase uuids only", () => {
    expect(isUuid(ID)).toBe(true);
    expect(isUuid(ID.toUpperCase())).toBe(false);
    expect(isUuid(ID.replaceAll("-", ""))).toBe(false);
  });
});
