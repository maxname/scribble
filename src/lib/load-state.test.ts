import { describe, expect, it } from "vitest";
import { loadState } from "./load-state";

describe("loadState", () => {
  it("shows a failed first load as an error, not as loading", () => {
    // GET /pages answered 500: no data, the query failed.
    expect(loadState({ data: undefined, isError: true })).toBe("error");
  });

  it("waits while there is nothing yet", () => {
    expect(loadState({ data: undefined, isError: false })).toBe("loading");
  });

  it("keeps showing the data when a refetch fails", () => {
    expect(loadState({ data: [], isError: true })).toBe("ready");
    expect(loadState({ data: [{ id: "p" }], isError: false })).toBe("ready");
  });
});
