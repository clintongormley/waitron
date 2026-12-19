import { describe, expect, it } from "vitest";
import { filedLineOf, pairFiling, type BillFiling } from "./cancellation-refund-value.js";

type Line = { id: string; parentLineId: string | null };

const stored = (line: Line) => ({ quantity: 1000, ...line }) as BillFiling["stored"][number];
const filed = (row: Line & { lineGross: number; setMenuPart?: number }) =>
  ({ quantity: 1000, setMenuPart: null, ...row }) as BillFiling["filed"][number];
const bound = (lineId: string) => [lineId, { lineId, cohortId: "c", ordinal: 1 }] as const;

/** What `filedLineOf` reads for each stored line of the filing. */
function readEach(filing: BillFiling) {
  const pairs = pairFiling(filing);
  return filing.stored.map((line) => filedLineOf(filing, pairs, line));
}

describe("filedLineOf", () => {
  it("reads a line in no portion cohort from the row at its position, a set menu's part aside", () => {
    expect(
      readEach({
        stored: [
          stored({ id: "dish", parentLineId: null }),
          stored({ id: "extra", parentLineId: "dish" }),
        ],
        filed: [
          filed({ id: "r1", parentLineId: null, lineGross: 1650, setMenuPart: 1200 }),
          filed({ id: "r2", parentLineId: "r1", lineGross: 100 }),
        ],
        bindings: new Map(),
        links: [],
      }),
    ).toEqual([450, 100]);
  });

  it("reads nothing for a line in no portion cohort when the positions do not pair", () => {
    expect(
      readEach({
        stored: [stored({ id: "dish", parentLineId: null })],
        filed: [],
        bindings: new Map(),
        links: [],
      }),
    ).toEqual([undefined]);
  });

  it("reads a portion's share of its dish row and of its one extra's row", () => {
    expect(
      readEach({
        stored: [
          stored({ id: "a", parentLineId: null }),
          stored({ id: "a+", parentLineId: "a" }),
          stored({ id: "b", parentLineId: null }),
          stored({ id: "b+", parentLineId: "b" }),
        ],
        filed: [
          filed({ id: "dishes", parentLineId: null, lineGross: 3301 }),
          filed({ id: "extras", parentLineId: "dishes", lineGross: 201 }),
        ].map((row) => ({ ...row, quantity: 2000 })),
        bindings: new Map([bound("a"), bound("b")]),
        links: ["a", "b"].flatMap((dishLineId) => [
          { saleLineId: "dishes", dishLineId },
          { saleLineId: "extras", dishLineId },
        ]),
      }),
    ).toEqual([1651, 101, 1650, 100]);
  });

  it("reads nothing for a portion with two extras", () => {
    expect(
      readEach({
        stored: [
          stored({ id: "a", parentLineId: null }),
          stored({ id: "a1", parentLineId: "a" }),
          stored({ id: "a2", parentLineId: "a" }),
        ],
        filed: [
          filed({ id: "dish", parentLineId: null, lineGross: 1650 }),
          filed({ id: "x1", parentLineId: "dish", lineGross: 100 }),
          filed({ id: "x2", parentLineId: "dish", lineGross: 200 }),
        ],
        bindings: new Map([bound("a")]),
        links: ["dish", "x1", "x2"].map((saleLineId) => ({ saleLineId, dishLineId: "a" })),
      }),
    ).toEqual([undefined, undefined, undefined]);
  });
});
