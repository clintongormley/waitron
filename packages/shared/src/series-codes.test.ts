import { describe, expect, it } from "vitest";
import { DEFAULT_SERIES_CODES, prefixOf, seriesCodesFor } from "./series-codes.js";

const B2 = {
  seriesCode: "B2-S",
  fullSeriesCode: "B2-F",
  correctiveSeriesCode: "B2-SR",
  fullCorrectiveSeriesCode: "B2-FR",
};

describe("seriesCodesFor", () => {
  it("blank gives exactly S, F, SR, FR", () => {
    const plain = {
      seriesCode: "S",
      fullSeriesCode: "F",
      correctiveSeriesCode: "SR",
      fullCorrectiveSeriesCode: "FR",
    };
    expect(seriesCodesFor("")).toEqual(plain);
    expect(DEFAULT_SERIES_CODES).toEqual(plain);
  });

  it("puts the prefix and a dash in front of all four", () => {
    expect(seriesCodesFor("B2")).toEqual(B2);
  });
});

describe("prefixOf", () => {
  it.each(["B", "B2", "7", "BAR200"])(
    "reads %s back from the four codes made with it",
    (prefix) => {
      expect(prefixOf(seriesCodesFor(prefix))).toBe(prefix);
    },
  );

  it("bar-S, TERRACE1-S and a mixed set have no prefix", () => {
    expect(prefixOf(DEFAULT_SERIES_CODES)).toBe("");
    for (const other of ["bar", "TERRACE1", "B-2", "\u00d1", " B2", "B2\n"])
      expect(prefixOf(seriesCodesFor(other)), JSON.stringify(other)).toBe("");
    for (const [field, code] of Object.entries({
      seriesCode: "S",
      fullSeriesCode: "B3-F",
      correctiveSeriesCode: "B2-S",
      fullCorrectiveSeriesCode: "FR",
    }))
      expect(prefixOf({ ...B2, [field]: code }), field).toBe("");
    expect(prefixOf({ ...B2, seriesCode: "B2-S-0FY3V" })).toBe("");
  });
});
