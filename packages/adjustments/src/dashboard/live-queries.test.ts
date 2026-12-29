import { describe, expect, it } from "vitest";
import { QUERY_DEPENDENCIES } from "./live-queries.js";

describe("the entries list's live data", () => {
  it("tracks adjustments independently of bill refunds", () => {
    expect(QUERY_DEPENDENCIES.entries).toContain("adjustments");
    expect(QUERY_DEPENDENCIES.entries).not.toContain("adjustment_refunds");
    expect(QUERY_DEPENDENCIES.entries).not.toContain("refunds");
  });
});
