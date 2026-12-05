import { describe, expect, it } from "vitest";
import { refuseRestatementPastLines, type SaleRows } from "./restatement-lines.js";

/** A 9.00 burger at 21%, 8.00 of it a divided set menu's share, and a 0.00 set menu row. */
const invoice = {
  rows: [
    {
      id: "menu",
      lineTotal: 0,
      lineGross: 0,
      vatRate: 2100,
      setMenuPart: -800,
      correctsLineId: null,
    },
    {
      id: "burger",
      lineTotal: 744,
      lineGross: 900,
      vatRate: 2100,
      setMenuPart: 800,
      correctsLineId: null,
    },
  ],
  vatBreakdown: [{ rate: "21.00", base: "7.44", tax: "1.56" }],
};

/** One version taking `gross` cents off the burger, `part` of them off its share. */
function taking(gross: number, part: number | null): SaleRows {
  return {
    rows: [
      {
        lineTotal: -Math.round(gross / 1.21),
        lineGross: -gross,
        vatRate: 2100,
        setMenuPart: part === null ? null : -part,
        correctsLineId: "burger",
      },
    ],
    vatBreakdown: [],
  };
}

/** What `refuseRestatementPastLines` throws for `versions`, the last one the restatement filed. */
const refusal = (versions: SaleRows[]) => {
  try {
    refuseRestatementPastLines(invoice, versions.slice(0, -1), versions.at(-1)!);
    return null;
  } catch (error) {
    return error;
  }
};

describe("refuseRestatementPastLines", () => {
  it("admits taking the whole share and the whole own price over two versions", () => {
    expect(refusal([taking(800, 800), taking(100, null)])).toBeNull();
  });

  it("refuses earlier versions already past a limit as unusable history, whatever the new one takes", () => {
    // The new one taking nothing, giving 0.50 more back, or putting back what took the line past.
    for (const change of [taking(0, null), taking(50, null), taking(-100, -100)]) {
      expect(refusal([taking(900, 900), change])).toMatchObject({
        code: "sale.correction_history_unusable",
      });
    }
  });

  it("refuses taking more than its own price off it", () => {
    expect(refusal([taking(200, null)])).toMatchObject({ code: "sale.correction_amount_invalid" });
  });

  it("refuses taking more than the share off it", () => {
    expect(refusal([taking(900, 900)])).toMatchObject({ code: "sale.correction_amount_invalid" });
  });

  it("refuses giving back onto the own price more than was taken off it", () => {
    expect(refusal([taking(-100, null)])).toMatchObject({
      code: "sale.correction_amount_invalid",
    });
  });

  it("refuses giving back onto the share more than was taken off it", () => {
    expect(refusal([taking(-100, -100)])).toMatchObject({
      code: "sale.correction_amount_invalid",
    });
  });

  it("admits a full correction whose rows with no stored gross share their band's rounding", () => {
    const lines = Array.from({ length: 15 }, (_, index) => ({
      id: `r${index}`,
      lineTotal: 3,
      lineGross: 4,
      vatRate: 2100,
      correctsLineId: null,
    }));
    const change: SaleRows = {
      rows: lines.map((line) => ({
        lineTotal: -3,
        lineGross: null,
        vatRate: 2100,
        correctsLineId: line.id,
      })),
      vatBreakdown: [{ rate: "21.00", base: "-0.45", tax: "-0.09" }],
    };
    // Nine rows print -0.04 and six -0.03, each within its line's 0.04.
    expect(() =>
      refuseRestatementPastLines(
        { rows: lines, vatBreakdown: [{ rate: "21.00", base: "0.45", tax: "0.09" }] },
        [],
        change,
      ),
    ).not.toThrow();
  });

  it("leaves a row naming a line not on the invoice to its own refusal", () => {
    const elsewhere = taking(5000, null);
    expect(
      refusal([{ ...elsewhere, rows: [{ ...elsewhere.rows[0]!, correctsLineId: "other" }] }]),
    ).toBeNull();
  });
});
