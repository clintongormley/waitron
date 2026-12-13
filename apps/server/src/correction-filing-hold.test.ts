import { describe, expect, it } from "vitest";
import type { Database } from "@waitron/db";
import { correctionFilingHeld, holdCorrectionFiling } from "./correction-filing-hold.js";

describe("holding a correction from the background pass", () => {
  it("holds until every holder lets go, each release counting once", () => {
    const db = {} as Database;
    const first = holdCorrectionFiling(db, "c1");
    const second = holdCorrectionFiling(db, "c1");
    expect(correctionFilingHeld(db, "c1")).toBe(true);
    first();
    first();
    expect(correctionFilingHeld(db, "c1")).toBe(true);
    second();
    expect(correctionFilingHeld(db, "c1")).toBe(false);
  });

  it("holds one correction only, on one database only", () => {
    const db = {} as Database;
    const release = holdCorrectionFiling(db, "c1");
    expect(correctionFilingHeld(db, "c2")).toBe(false);
    expect(correctionFilingHeld({} as Database, "c1")).toBe(false);
    release();
  });
});
