import { describe, expect, it } from "vitest";
import {
  allocateCorrectionAmounts,
  type CorrectionAmountAllocation,
} from "@waitron/core/src/correction-allocation.js";
import { centsToDecimal, decimal, decimalToCents, sumDecimals } from "@waitron/shared";

/** A line at 10% VAT, its base rounded as a ticket's is. */
const line = (id: string, lineNo: number, gross: string) => ({
  id,
  lineNo,
  rate: decimal("10"),
  gross: decimal(gross),
  base: centsToDecimal(Math.round(decimalToCents(decimal(gross)) / 1.1)),
  menu: decimal(gross),
});

const PAELLA_AND_STEAK = [line("paella", 1, "18.50"), line("steak", 2, "18.50")];
const CROQUETTES_AND_STEAK = [line("croquettes", 1, "12.00"), line("steak", 2, "18.00")];

/** A press: what it gives back and, ticked, the lines it names. */
type Press = { gross: string; lineIds?: string[] };
type After = { off: string; left: string };

/** Section 5's table: every press filed at once, in cash, one leg each. */
function run(lines: ReturnType<typeof line>[], dish: string, presses: Press[]): After[] {
  const consumed: CorrectionAmountAllocation[] = [];
  const gross = decimalToCents(lines.find((row) => row.id === dish)!.gross);
  const vatBreakdown = [
    {
      rate: decimal("10"),
      base: sumDecimals(lines.map((row) => row.base)),
      tax: centsToDecimal(
        lines.reduce(
          (total, row) => total + decimalToCents(row.gross) - decimalToCents(row.base),
          0,
        ),
      ),
    },
  ];
  return presses.map((press) => {
    const preview = allocateCorrectionAmounts(
      { lines, vatBreakdown, consumed },
      {
        gross: decimal(press.gross),
        ...(press.lineIds === undefined ? {} : { lineIds: press.lineIds }),
      },
    );
    consumed.push(...preview.allocations);
    const off = preview.allocations
      .filter((part) => part.saleLineId === dish)
      .reduce((total, part) => total + decimalToCents(part.gross), 0);
    const left =
      gross -
      consumed
        .filter((part) => part.saleLineId === dish)
        .reduce((total, part) => total + decimalToCents(part.gross), 0);
    return { off: centsToDecimal(off), left: centsToDecimal(left) };
  });
}

describe("what is left after successive corrections", () => {
  it.each([
    {
      name: "goodwill 18.50, then the steak ticked 9.25, then the paella 9.25",
      lines: PAELLA_AND_STEAK,
      dish: "paella",
      presses: [
        { gross: "18.50" },
        { gross: "9.25", lineIds: ["steak"] },
        { gross: "9.25", lineIds: ["paella"] },
      ],
      after: [
        { off: "9.25", left: "9.25" },
        { off: "0.00", left: "9.25" },
        { off: "9.25", left: "0.00" },
      ],
    },
    {
      name: "both ticked, 20.00 of 37.00",
      lines: PAELLA_AND_STEAK,
      dish: "paella",
      presses: [{ gross: "20.00", lineIds: ["paella", "steak"] }],
      after: [{ off: "10.00", left: "8.50" }],
    },
    {
      name: "the paella alone, 10.00 then 8.50",
      lines: PAELLA_AND_STEAK,
      dish: "paella",
      presses: [
        { gross: "10.00", lineIds: ["paella"] },
        { gross: "8.50", lineIds: ["paella"] },
      ],
      after: [
        { off: "10.00", left: "8.50" },
        { off: "8.50", left: "0.00" },
      ],
    },
    {
      name: "two croquettes, ticked 6.00 twice",
      lines: CROQUETTES_AND_STEAK,
      dish: "croquettes",
      presses: [
        { gross: "6.00", lineIds: ["croquettes"] },
        { gross: "6.00", lineIds: ["croquettes"] },
      ],
      after: [
        { off: "6.00", left: "6.00" },
        { off: "6.00", left: "0.00" },
      ],
    },
    {
      name: "goodwill 6.00 on two croquettes and a steak of 18.00, then ticked 6.00",
      lines: CROQUETTES_AND_STEAK,
      dish: "croquettes",
      presses: [{ gross: "6.00" }, { gross: "6.00", lineIds: ["croquettes"] }],
      after: [
        { off: "2.40", left: "9.60" },
        { off: "6.00", left: "3.60" },
      ],
    },
  ])("$name", ({ lines, dish, presses, after }) => {
    expect(run(lines, dish, presses)).toEqual(after);
  });
});
