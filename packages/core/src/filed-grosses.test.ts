import { describe, expect, it } from "vitest";
import { receiptGrosses, soldGrosses } from "./filed-grosses.js";

describe("receiptGrosses", () => {
  it("takes a one-cent difference from its band off the last row at that rate with no stored gross", () => {
    const grosses = receiptGrosses(
      [
        { id: "a", lineTotal: 105, lineGross: null, vatRate: 1000 },
        { id: "b", lineTotal: 195, lineGross: null, vatRate: 1000 },
        { id: "c", lineTotal: 300, lineGross: 363, vatRate: 2100 },
      ],
      [
        { rate: "10.00", base: "3.00", tax: "0.30" },
        { rate: "21.00", base: "3.00", tax: "0.63" },
      ],
    );
    // a: 1.05 and its 10%, 0.11; b: the band's 3.30 less a's 1.16, not its own 1.95 and 0.20.
    expect(Object.fromEntries(grosses)).toEqual({ a: "1.16", b: "2.14", c: "3.63" });
  });

  it("spreads a band's rounding a cent at a time from the last row, so no charge prints as a credit", () => {
    const rows = Array.from({ length: 15 }, (_, index) => ({
      id: `r${index}`,
      lineTotal: 3,
      lineGross: null,
      vatRate: 2100,
    }));
    const grosses = receiptGrosses(rows, [{ rate: "21.00", base: "0.45", tax: "0.09" }]);
    // Each row's own 0.03 and its 21% is 0.04, fifteen of them 0.60, six cents over the band's 0.54.
    expect(rows.map((row) => grosses.get(row.id))).toEqual([
      ...Array<string>(9).fill("0.04"),
      ...Array<string>(6).fill("0.03"),
    ]);
  });

  it("keeps a correction's rows with no stored gross negative, adding up to its negative band", () => {
    const rows = Array.from({ length: 15 }, (_, index) => ({
      id: `r${index}`,
      lineTotal: -3,
      lineGross: null,
      vatRate: 2100,
    }));
    const grosses = receiptGrosses(rows, [{ rate: "21.00", base: "-0.45", tax: "-0.09" }]);
    expect(rows.map((row) => grosses.get(row.id))).toEqual([
      ...Array<string>(9).fill("-0.04"),
      ...Array<string>(6).fill("-0.03"),
    ]);
  });

  it("goes round the rows again when the band needs more cents than there are rows", () => {
    const grosses = receiptGrosses(
      [
        { id: "a", lineTotal: 100, lineGross: null, vatRate: 2100 },
        { id: "b", lineTotal: 100, lineGross: null, vatRate: 2100 },
        { id: "c", lineTotal: 100, lineGross: 121, vatRate: 2100 },
      ],
      [{ rate: "21", base: "3.00", tax: "0.68" }],
    );
    // a and b compute 1.21 each; the band leaves them 2.47, five cents more: c keeps its stored 1.21.
    expect(Object.fromEntries(grosses)).toEqual({ a: "1.23", b: "1.24", c: "1.21" });
  });

  it("splits a band over a thousand euros off evenly, the odd cent to the last row", () => {
    const grosses = receiptGrosses(
      [
        { id: "a", lineTotal: 100, lineGross: null, vatRate: 2100 },
        { id: "b", lineTotal: 100, lineGross: null, vatRate: 2100 },
      ],
      [{ rate: "21", base: "1001.00", tax: "1.43" }],
    );
    // a and b compute 1.21 each; the band's 1002.43 is 1000.01 more.
    expect(Object.fromEntries(grosses)).toEqual({ a: "501.21", b: "501.22" });
  });

  it("counts every band at one rate together, however its rate is written", () => {
    const grosses = receiptGrosses(
      [{ id: "a", lineTotal: 1000, lineGross: null, vatRate: 2100 }],
      [
        { rate: "21", base: "4.00", tax: "0.84" },
        { rate: "21.00", base: "6.00", tax: "1.26" },
      ],
    );
    expect(Object.fromEntries(grosses)).toEqual({ a: "12.10" });
  });

  it("leaves rows at a rate with no band, and stored grosses, as they are", () => {
    const grosses = receiptGrosses(
      [
        { id: "a", lineTotal: 300, lineGross: 400, vatRate: 2100 },
        { id: "b", lineTotal: 105, lineGross: null, vatRate: 1000 },
      ],
      [{ rate: "21", base: "3.00", tax: "0.63" }],
    );
    expect(Object.fromEntries(grosses)).toEqual({ a: "4.00", b: "1.16" });
  });
});

describe("soldGrosses", () => {
  it("takes a divided set menu's part off the row's filed gross", () => {
    const grosses = soldGrosses(
      [
        { id: "menu", lineTotal: 1000, lineGross: 1100, vatRate: 1000, setMenuPart: null },
        { id: "dish", lineTotal: 300, lineGross: null, vatRate: 1000, setMenuPart: 200 },
      ],
      [{ rate: "10", base: "13.00", tax: "1.30" }],
    );
    expect(Object.fromEntries(grosses)).toEqual({ menu: "11.00", dish: "1.30" });
  });
});
