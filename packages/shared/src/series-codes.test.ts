import { describe, expect, it } from "vitest";
import {
  DEFAULT_SERIES_CODES,
  lettersFault,
  prefixOf,
  seriesCodesFor,
  seriesCodesWith,
  tidyLetters,
} from "./series-codes.js";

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

it("letters lose their spaces and become capitals, except those whose capital is made of others", () => {
  const typed = ["b2", " Bar 2\t", "pe\u00f1a", "stra\u00dfe", "\u212a2"];
  expect(typed.map(tidyLetters).join()).toBe("B2,BAR2,PE\u00d1A,STRA\u00dfE,\u212a2");
});

it("letters are 1 to 6 capitals or digits, and the first character that is not is named", () => {
  expect(["B", "7", "BAR200"].map(lettersFault)).toEqual(Array(3).fill(undefined));
  const wrong = ["", "BAR2000", "B-2000\u00d1", "b2", "B2\n", "BN\u0303", "B\u0301A"];
  expect(wrong.map(lettersFault)).toEqual([
    ...["empty", "long", { character: "-" }, { character: "b" }, { character: "\n" }],
    ...[{ character: "N\u0303" }, { character: "B\u0301" }],
  ]);
});

it("no letters keeps codes that have none, and gives the defaults in place of any others", () => {
  const bar = seriesCodesFor("bar");
  expect(seriesCodesWith(Object.assign({ legalName: "Bar" }, bar), "")).toEqual(bar);
  const own = { ...DEFAULT_SERIES_CODES, seriesCode: "X" };
  expect(seriesCodesWith({ seriesCode: "X" }, "")).toEqual(own);
  expect(seriesCodesWith(undefined, "")).toEqual(DEFAULT_SERIES_CODES);
  expect(seriesCodesWith(B2, "")).toEqual(DEFAULT_SERIES_CODES);
  for (const held of [bar, B2, undefined])
    expect(seriesCodesWith(held, "C3")).toEqual(seriesCodesFor("C3"));
});
