import { describe, expect, it } from "vitest";
import {
  decimal,
  addDecimal,
  subtractDecimal,
  multiplyDecimal,
  compareDecimal,
  sumDecimals,
  baseFromGross,
  centToMove,
  vatSignRefused,
  centsToDecimal,
} from "@waitron/shared";
import {
  allocateCorrectionAmounts,
  type CorrectionAmountHistory,
} from "./correction-allocation.js";
import { deductionsTaken } from "./deductions-taken.js";

const d = decimal;
const line = (
  id: string,
  lineNo: number,
  rate: string,
  gross: string,
  base: string,
  menu = gross,
) => ({
  id,
  lineNo,
  rate: d(rate),
  gross: d(gross),
  base: d(base),
  menu: d(menu),
});
const part = (saleLineId: string, rate: string, gross: string, base: string, tax: string) => ({
  saleLineId,
  rate: d(rate),
  gross: d(gross),
  base: d(base),
  tax: d(tax),
});

const oneRate = () => smallBill("10", "11.00", "10.00", 1);

function mixedRates(): CorrectionAmountHistory {
  const history = oneRate();
  history.lines.push(line("wine", 2, "21", "12.10", "10"));
  history.vatBreakdown.push({ rate: d("21"), base: d("10"), tax: d("2.10") });
  return history;
}

describe("correction amount allocation", () => {
  it.each([
    ["2.00", "1.82", "0.18"],
    ["5.50", "5.00", "0.50"],
  ])("keeps %s gross at 10%% as %s base and %s VAT", (gross, base, tax) => {
    expect(allocateCorrectionAmounts(oneRate(), { gross: d(gross) })).toEqual({
      gross,
      allocations: [{ saleLineId: "dish", rate: "10.00", gross, base, tax }],
      vatBreakdown: [{ rate: "10.00", base, tax }],
    });
  });

  it("shares two euros across the selected original rates by remaining gross", () => {
    const history = mixedRates();
    expect(
      allocateCorrectionAmounts(history, { gross: d("2.00"), lineIds: ["wine", "dish"] }),
    ).toEqual({
      gross: "2.00",
      allocations: [
        { saleLineId: "dish", rate: "10.00", gross: "0.95", base: "0.86", tax: "0.09" },
        { saleLineId: "wine", rate: "21.00", gross: "1.05", base: "0.87", tax: "0.18" },
      ],
      vatBreakdown: [
        { rate: "10.00", base: "0.86", tax: "0.09" },
        { rate: "21.00", base: "0.87", tax: "0.18" },
      ],
    });
  });

  it("uses the approved cents at each rate", () => {
    expect(
      allocateCorrectionAmounts(mixedRates(), {
        gross: d("2.00"),
        lineAmounts: { dish: 150, wine: 50 },
      }).vatBreakdown,
    ).toEqual([
      { rate: "10.00", base: "1.36", tax: "0.14" },
      { rate: "21.00", base: "0.41", tax: "0.09" },
    ]);
  });

  it("takes the stored VAT cent on the second of three one-cent reductions, so no VAT is left on no base", () => {
    const history = smallBill("21", "0.03", "0.02", 1);
    const first = allocateCorrectionAmounts(history, { gross: d("0.01") });
    expect(first.vatBreakdown).toEqual([{ rate: "21.00", base: "0.01", tax: "0.00" }]);
    history.consumed.push(...first.allocations);
    const second = allocateCorrectionAmounts(history, { gross: d("0.01") });
    expect(second.vatBreakdown).toEqual([{ rate: "21.00", base: "0.00", tax: "0.01" }]);
    history.consumed.push(...second.allocations);
    const last = allocateCorrectionAmounts(history, { gross: d("0.01") });
    expect(last.allocations).toEqual([
      { saleLineId: "dish", rate: "21.00", gross: "0.01", base: "0.01", tax: "0.00" },
    ]);
  });

  it("uses cumulative base rather than rounding every three-cent return separately", () => {
    const history = smallBill("21", "0.09", "0.07", 1);
    const first = allocateCorrectionAmounts(history, { gross: d("0.03") });
    expect(first.vatBreakdown).toEqual([{ rate: "21.00", base: "0.02", tax: "0.01" }]);
    history.consumed.push(...first.allocations);
    const second = allocateCorrectionAmounts(history, { gross: d("0.03") });
    expect(second.vatBreakdown).toEqual([{ rate: "21.00", base: "0.03", tax: "0.00" }]);
    history.consumed.push(...second.allocations);
    expect(allocateCorrectionAmounts(history, { gross: d("0.03") }).vatBreakdown).toEqual([
      { rate: "21.00", base: "0.02", tax: "0.01" },
    ]);
  });

  it("counts consumed allocation against line and rate capacity", () => {
    const history = oneRate();
    history.lines.push(line("second", 2, "10", "11.00", "10.00"));
    history.vatBreakdown = [{ rate: d("10"), base: d("20.00"), tax: d("2.00") }];
    history.consumed.push(part("dish", "10", "9.90", "9.00", "0.90"));
    expect(allocateCorrectionAmounts(history, { gross: d("2.20") })).toEqual({
      gross: "2.20",
      allocations: [
        { saleLineId: "dish", rate: "10.00", gross: "1.10", base: "1.00", tax: "0.10" },
        { saleLineId: "second", rate: "10.00", gross: "1.10", base: "1.00", tax: "0.10" },
      ],
      vatBreakdown: [{ rate: "10.00", base: "2.00", tax: "0.20" }],
    });
  });

  it("distributes the authoritative stored rate base across uneven lines", () => {
    const history: CorrectionAmountHistory = {
      lines: [
        line("rounding-cent", 1, "21", "0.01", "0.00"),
        line("base", 2, "21", "0.02", "0.02"),
      ],
      vatBreakdown: [{ rate: d("21"), base: d("0.02"), tax: d("0.01") }],
      consumed: [],
    };
    expect(allocateCorrectionAmounts(history, { gross: d("0.03") }).allocations).toEqual([
      { saleLineId: "rounding-cent", rate: "21.00", gross: "0.01", base: "0.01", tax: "0.00" },
      { saleLineId: "base", rate: "21.00", gross: "0.02", base: "0.01", tax: "0.01" },
    ]);
  });

  it("keeps four one-cent lines correctable as cumulative VAT rounding moves between them", () => {
    const history: CorrectionAmountHistory = {
      lines: ["a", "b", "c", "d"].map((id, index) =>
        line(id, index + 1, "21", "0.01", index === 3 ? "0.00" : "0.01"),
      ),
      vatBreakdown: [{ rate: d("21"), base: d("0.03"), tax: d("0.01") }],
      consumed: [],
    };
    for (const [id, base, tax] of [
      ["a", "0.01", "0.00"],
      ["b", "0.01", "0.00"],
      ["c", "0.00", "0.01"],
      ["d", "0.01", "0.00"],
    ]) {
      const next = allocateCorrectionAmounts(history, { gross: d("0.01") });
      expect(next.allocations).toEqual([
        { saleLineId: id, rate: "21.00", gross: "0.01", base, tax },
      ]);
      history.consumed.push(...next.allocations);
    }
  });

  it("breaks equal remainders by original line number then id, independently of input order", () => {
    const history: CorrectionAmountHistory = {
      lines: [
        line("z", 2, "0", "1.00", "1.00"),
        line("b", 1, "0", "1.00", "1.00"),
        line("a", 1, "0", "1.00", "1.00"),
      ],
      vatBreakdown: [{ rate: d("0"), base: d("3.00"), tax: d("0") }],
      consumed: [],
    };
    for (const lines of [
      history.lines,
      [...history.lines].reverse(),
      [...history.lines.slice(1), history.lines[0]!],
    ]) {
      expect(
        allocateCorrectionAmounts(
          { ...history, lines },
          { gross: d("0.01"), lineIds: lines.map((l) => l.id) },
        ).allocations,
      ).toEqual([{ saleLineId: "a", rate: "0.00", gross: "0.01", base: "0.01", tax: "0.00" }]);
    }
  });

  it("credits a line only within its selected scope", () => {
    const history = oneRate();
    history.lines.push(line("other", 2, "10", "11.00", "10.00"));
    history.vatBreakdown = [{ rate: d("10"), base: d("20.00"), tax: d("2.00") }];
    expect(
      allocateCorrectionAmounts(history, { gross: d("2.00"), lineIds: ["other"] }).allocations,
    ).toEqual([{ saleLineId: "other", rate: "10.00", gross: "2.00", base: "1.82", tax: "0.18" }]);
  });

  it("keeps exact cents at the largest supported money value", () => {
    const history: CorrectionAmountHistory = {
      lines: [line("dish", 1, "0", "999999999999.99", "999999999999.99")],
      vatBreakdown: [{ rate: d("0"), base: d("999999999999.99"), tax: d("0") }],
      consumed: [],
    };
    expect(allocateCorrectionAmounts(history, { gross: d("999999999999.98") }).allocations).toEqual(
      [
        {
          saleLineId: "dish",
          rate: "0.00",
          gross: "999999999999.98",
          base: "999999999999.98",
          tax: "0.00",
        },
      ],
    );
  });

  it.each(["0", "-1", "0.001", "1.001", "1000000000000", "11.01"])(
    "refuses an invalid or unavailable amount %s",
    (gross) => {
      expect(() => allocateCorrectionAmounts(oneRate(), { gross: d(gross) })).toThrowError(
        expect.objectContaining({ code: "sale.correction_amount_invalid" }),
      );
    },
  );

  it("accepts extra zero places without changing the amount", () => {
    expect(allocateCorrectionAmounts(oneRate(), { gross: d("2.0000") }).gross).toBe("2.00");
  });

  it.each([
    [[], "empty"],
    [["missing"], "missing"],
    [["dish", "dish"], "duplicate"],
  ] as const)("refuses an invalid explicit scope %j", (lineIds, reason) => {
    expect(() => allocateCorrectionAmounts(mixedRates(), { gross: d("1"), lineIds })).toThrowError(
      expect.objectContaining({
        code: "sale.correction_scope_invalid",
        params: { reason },
      }),
    );
  });

  it("does not credit an exhausted line again", () => {
    const history = oneRate();
    history.consumed.push(part("dish", "10", "11", "10", "1"));
    expect(() => allocateCorrectionAmounts(history, { gross: d("0.01") })).toThrowError(
      expect.objectContaining({ code: "sale.correction_amount_invalid" }),
    );
  });

  it.each([
    ["0.11", "0.00", "0.00", "0.01"],
    ["0.00", "0.11", "0.01", "0.00"],
  ])(
    "takes no negative base or VAT after an earlier base/VAT of %s/%s off the rate",
    (base, tax, newBase, newTax) => {
      const history: CorrectionAmountHistory = {
        lines: [line("dish", 1, "21", "1.21", "1.00")],
        vatBreakdown: [{ rate: d("21"), base: d("1.00"), tax: d("0.21") }],
        consumed: [
          { saleLineId: "dish", rate: d("21"), gross: d("0.11"), base: d(base), tax: d(tax) },
        ],
      };
      expect(allocateCorrectionAmounts(history, { gross: d("0.01") }).vatBreakdown).toEqual([
        { rate: "21.00", base: newBase, tax: newTax },
      ]);
    },
  );

  it("starts the amount scope automatically once only one rate has remaining value", () => {
    const history = mixedRates();
    history.consumed.push(part("wine", "21", "12.10", "10", "2.10"));
    expect(allocateCorrectionAmounts(history, { gross: d("2") }).allocations).toEqual([
      { saleLineId: "dish", rate: "10.00", gross: "2.00", base: "1.82", tax: "0.18" },
    ]);
  });

  it("gives a free dish no refund while another line has value", () => {
    const history = oneRate();
    history.lines.push(line("complimentary", 2, "10", "0", "0"));
    expect(allocateCorrectionAmounts(history, { gross: d("2") }).allocations).toEqual([
      { saleLineId: "dish", rate: "10.00", gross: "2.00", base: "1.82", tax: "0.18" },
    ]);
  });

  it("shares nothing to a line at 0.00 standing at a rate the split has no group for", () => {
    const history = oneRate();
    history.lines.push(line("given-back", 2, "21", "0", "0", "3.00"));
    expect(allocateCorrectionAmounts(history, { gross: d("2") }).allocations).toEqual([
      { saleLineId: "dish", rate: "10.00", gross: "2.00", base: "1.82", tax: "0.18" },
    ]);
  });

  it.each([
    ["1.21", "1.00"],
    ["0.01", "0.00"],
  ])("refuses a line of %s, base %s, at a rate the split has no group for", (gross, base) => {
    const history = oneRate();
    history.lines.push(line("unfiled", 2, "21", gross, base));
    expect(() => allocateCorrectionAmounts(history, { gross: d("2") })).toThrowError(
      expect.objectContaining({ code: "sale.correction_history_unusable" }),
    );
  });

  it.each([
    ["10.01", "10.01", "0.00"],
    ["1.01", "0.00", "1.01"],
  ])("refuses overspent unselected rate history %s/%s/%s", (gross, base, tax) => {
    const history = mixedRates();
    history.consumed.push({
      saleLineId: "dish",
      rate: d("10"),
      gross: d(gross),
      base: d(base),
      tax: d(tax),
    });
    expect(() =>
      allocateCorrectionAmounts(history, { gross: d("2"), lineIds: ["wine"] }),
    ).toThrowError(expect.objectContaining({ code: "sale.correction_history_unusable" }));
  });

  it.each([
    ["line", "gross", "-11"],
    ["line", "base", "-1"],
    ["line", "base", "12"],
    ["line", "gross", "11.001"],
    ["line", "base", "10.001"],
    ["line", "gross", "1000000000000"],
    ["line", "menu", "-1"],
    ["line", "rate", "-1"],
    ["line", "rate", "10.001"],
    ["line", "rate", "100.01"],
    ["vat", "base", "9.99"],
    ["vat", "tax", "1.01"],
    ["vat", "tax", "-1"],
    ["prior", "saleLineId", "foreign"],
    ["prior", "rate", "21"],
    ["prior", "gross", "-1.10"],
    ["prior", "gross", "1.101"],
    ["prior", "gross", "1.11"],
  ])("refuses inconsistent %s %s %s", (target, field, value) => {
    const history = oneRate();
    history.consumed.push(part("dish", "10", "1.10", "1", "0.10"));
    expect(allocateCorrectionAmounts(history, { gross: d("0.01") }).gross).toBe("0.01");
    const row =
      target === "line"
        ? history.lines[0]!
        : target === "vat"
          ? history.vatBreakdown[0]!
          : history.consumed[0]!;
    Object.assign(row, { [field!]: field === "saleLineId" ? value : d(value!) });
    expect(() => allocateCorrectionAmounts(history, { gross: d("0.01") })).toThrowError(
      expect.objectContaining({ code: "sale.correction_history_unusable" }),
    );
  });

  it.each([
    "duplicate id",
    "missing rate",
    "duplicate rate",
    "unexplained rate",
    "line number",
    "prior base",
    "prior VAT",
    "prior line gross",
  ])("refuses unreconciled history: %s", (cause) => {
    const history = oneRate();
    expect(allocateCorrectionAmounts(history, { gross: d("0.01") }).gross).toBe("0.01");
    if (cause === "duplicate id" || cause === "prior line gross") {
      history.lines.push({
        ...history.lines[0]!,
        id: cause === "duplicate id" ? "dish" : "second",
      });
      history.vatBreakdown = [{ rate: d("10"), base: d("20"), tax: d("2") }];
    }
    if (cause === "missing rate") history.vatBreakdown = [];
    if (cause === "duplicate rate") history.vatBreakdown.push({ ...history.vatBreakdown[0]! });
    if (cause === "unexplained rate")
      history.vatBreakdown.push({ rate: d("21"), base: d("0"), tax: d("0") });
    if (cause === "line number") history.lines[0]!.lineNo = 0;
    if (cause === "prior base") history.consumed.push(part("dish", "10", "10.01", "10.01", "0"));
    if (cause === "prior VAT") history.consumed.push(part("dish", "10", "1.01", "0", "1.01"));
    if (cause === "prior line gross")
      history.consumed.push(part("dish", "10", "12.10", "11", "1.10"));
    expect(() => allocateCorrectionAmounts(history, { gross: d("0.01") })).toThrowError(
      expect.objectContaining({ code: "sale.correction_history_unusable" }),
    );
  });

  it.each([
    ["21", "1.00", "0.83", 10, "9.90", "8.21", "1.69"],
    ["10", "1.80", "1.64", 8, "14.30", "13.03", "1.27"],
  ] as const)(
    "keeps stored rate budgets on a near-full %s%% refund",
    (rate, gross, base, count, refund, wantBase, wantTax) => {
      const history = smallBill(rate, gross, base, count);
      const result = allocateCorrectionAmounts(history, { gross: d(refund) });
      expect(result.vatBreakdown).toEqual([
        { rate: d(rate).concat(".00"), base: wantBase, tax: wantTax },
      ]);
      history.consumed.push(...result.allocations);
      const rest = allocateCorrectionAmounts(history, { gross: d("0.10") });
      expect(rest.vatBreakdown).toEqual([{ rate: rate + ".00", base: "0.09", tax: "0.01" }]);
    },
  );

  it("can refund every cent of small line-rounded bills without overspending base or VAT", () => {
    for (const [rate, gross, base, count, cents, totalBase, totalTax] of [
      ["21", "1.00", "0.83", 10, 1000, "8.30", "1.70"],
      ["10", "1.80", "1.64", 8, 1440, "13.12", "1.28"],
      ["21", "1.20", "0.99", 10, 1200, "9.90", "2.10"],
    ] as const) {
      for (let cent = 1; cent <= cents; cent++) {
        const history = smallBill(rate, gross, base, count);
        const amount = d((cent / 100).toFixed(2));
        const result = allocateCorrectionAmounts(history, { gross: amount });
        expect(result.gross).toBe(amount);
        const group = result.vatBreakdown[0]!;
        expect(compareDecimal(group.base, d(totalBase))).toBeLessThanOrEqual(0);
        expect(compareDecimal(group.tax, d(totalTax))).toBeLessThanOrEqual(0);
        history.consumed.push(...result.allocations);
        if (cent < cents) {
          const rest = allocateCorrectionAmounts(history, {
            gross: d(((cents - cent) / 100).toFixed(2)),
          });
          expect(addDecimal(group.base, rest.vatBreakdown[0]!.base)).toBe(d(totalBase));
          expect(addDecimal(group.tax, rest.vatBreakdown[0]!.tax)).toBe(d(totalTax));
        }
      }
      const history = smallBill(rate, gross, base, count);
      for (let cent = 0; cent < cents; cent++) {
        const next = allocateCorrectionAmounts(history, { gross: d("0.01") });
        // Fold only returns an allocator call has already checked one by one: it reads earlier
        // returns as per-line and per-rate sums, so this keeps every answer while capping each
        // call's cost.
        if (history.consumed.length > 4 * count) history.consumed = foldByLine(history.consumed);
        history.consumed.push(...next.allocations);
      }
      expect(sumDecimals(history.consumed.map((part) => part.base))).toBe(d(totalBase));
      expect(sumDecimals(history.consumed.map((part) => part.tax))).toBe(d(totalTax));
    }
  });

  it.each([
    ["4", "1.04", "1.00", "0.13", "0.13", "0.00"],
    ["0", "1.00", "1.00", "0.03", "0.03", "0.00"],
  ])(
    "pins gross/base/VAT for a partial %s%% refund",
    (rate, gross, base, refund, wantBase, tax) => {
      expect(
        allocateCorrectionAmounts(smallBill(rate!, gross!, base!, 1), { gross: d(refund!) })
          .vatBreakdown,
      ).toEqual([{ rate: rate + ".00", base: wantBase, tax }]);
    },
  );

  it("weighs menu price after an earlier return", () => {
    const history = smallBill("0", "10", "10", 2);
    history.consumed.push(part("0", "0", "5", "5", "0"));
    expect(allocateCorrectionAmounts(history, { gross: d("3") }).allocations).toEqual([
      { saleLineId: "0", rate: "0.00", gross: "1.50", base: "1.50", tax: "0.00" },
      { saleLineId: "1", rate: "0.00", gross: "1.50", base: "1.50", tax: "0.00" },
    ]);
  });

  it("shares an amount with no dishes chosen across every rate, as choosing them all does", () => {
    expect(allocateCorrectionAmounts(mixedRates(), { gross: d("2.00") })).toEqual(
      allocateCorrectionAmounts(mixedRates(), { gross: d("2.00"), lineIds: ["wine", "dish"] }),
    );
    expect(allocateCorrectionAmounts(discountedSalad("5.00"), { gross: d("3.00") })).toEqual(
      allocateCorrectionAmounts(discountedSalad("5.00"), {
        gross: d("3.00"),
        lineIds: ["salad", "water"],
      }),
    );
  });

  it.each([
    [
      "7.00",
      [
        { saleLineId: "a", rate: "10.00", gross: "5.00", base: "4.55", tax: "0.45" },
        { saleLineId: "b", rate: "21.00", gross: "2.00", base: "1.65", tax: "0.35" },
      ],
    ],
    [
      "1.00",
      [
        { saleLineId: "a", rate: "10.00", gross: "0.71", base: "0.65", tax: "0.06" },
        { saleLineId: "b", rate: "21.00", gross: "0.29", base: "0.24", tax: "0.05" },
      ],
    ],
  ])("shares %s across a €10.00 and a €4.00 dish by menu price", (gross, allocations) => {
    const history: CorrectionAmountHistory = {
      lines: [line("a", 1, "10", "10.00", "9.09"), line("b", 2, "21", "4.00", "3.31")],
      vatBreakdown: [
        { rate: d("10"), base: d("9.09"), tax: d("0.91") },
        { rate: d("21"), base: d("3.31"), tax: d("0.69") },
      ],
      consumed: [],
    };
    expect(allocateCorrectionAmounts(history, { gross: d(gross) }).allocations).toEqual(
      allocations,
    );
  });

  it.each([
    [
      "a salad discounted to €5.00",
      discountedSalad("5.00"),
      [
        { saleLineId: "salad", rate: "4.00", gross: "2.50", base: "2.40", tax: "0.10" },
        { saleLineId: "water", rate: "21.00", gross: "0.50", base: "0.41", tax: "0.09" },
      ],
    ],
    [
      "a salad discounted to €1.00, capped at what is left of it",
      discountedSalad("1.00"),
      [
        { saleLineId: "salad", rate: "4.00", gross: "1.00", base: "0.96", tax: "0.04" },
        { saleLineId: "water", rate: "21.00", gross: "2.00", base: "1.65", tax: "0.35" },
      ],
    ],
    [
      "a salad with €8.00 corrected before, capped at what is left of it",
      correctedSalad(),
      [
        { saleLineId: "salad", rate: "4.00", gross: "2.00", base: "1.93", tax: "0.07" },
        { saleLineId: "water", rate: "21.00", gross: "1.00", base: "0.83", tax: "0.17" },
      ],
    ],
  ])("shares €3.00 by menu price on %s", (_name, history, allocations) => {
    expect(allocateCorrectionAmounts(history, { gross: d("3.00") }).allocations).toEqual(
      allocations,
    );
  });

  it("caps line after line until no share is more than is left of its dish", () => {
    const history: CorrectionAmountHistory = {
      lines: [
        line("a", 1, "4", "1.00", "0.96", "10.00"),
        line("b", 2, "10", "2.00", "1.82", "5.00"),
        line("c", 3, "21", "10.00", "8.26", "5.00"),
      ],
      vatBreakdown: [
        { rate: d("4"), base: d("0.96"), tax: d("0.04") },
        { rate: d("10"), base: d("1.82"), tax: d("0.18") },
        { rate: d("21"), base: d("8.26"), tax: d("1.74") },
      ],
      consumed: [],
    };
    expect(
      allocateCorrectionAmounts(history, { gross: d("6.00") }).allocations.map((allocation) => [
        allocation.saleLineId,
        allocation.gross,
      ]),
    ).toEqual([
      ["a", "1.00"],
      ["b", "2.00"],
      ["c", "3.00"],
    ]);
  });

  it("refuses menu prices adding up to zero while money is left to share", () => {
    const history = smallBill("0", "1.00", "1.00", 1);
    history.lines[0]!.menu = d("0");
    expect(() => allocateCorrectionAmounts(history, { gross: d("0.50") })).toThrowError(
      expect.objectContaining({ code: "shared.invalid_decimal" }),
    );
  });

  it("splits a three-cent return across unequal original lines", () => {
    const history: CorrectionAmountHistory = {
      lines: [line("a", 1, "21", "0.05", "0.04"), line("b", 2, "21", "0.04", "0.03")],
      vatBreakdown: [{ rate: d("21"), base: d("0.07"), tax: d("0.02") }],
      consumed: [],
    };
    expect(allocateCorrectionAmounts(history, { gross: d("0.03") }).allocations).toEqual([
      { saleLineId: "a", rate: "21.00", gross: "0.02", base: "0.01", tax: "0.01" },
      { saleLineId: "b", rate: "21.00", gross: "0.01", base: "0.01", tax: "0.00" },
    ]);
  });

  it("normalises exhausted stored totals with extra zero places", () => {
    const history = oneRate();
    history.vatBreakdown[0]!.base = d("10.0000");
    history.vatBreakdown[0]!.tax = d("1.0000");
    expect(allocateCorrectionAmounts(history, { gross: d("11") }).vatBreakdown).toEqual([
      { rate: "10.00", base: "10.00", tax: "1.00" },
    ]);
  });

  it("leaves the frozen source and earlier allocations unchanged", () => {
    const history = oneRate();
    history.consumed.push(part("dish", "10", "1.10", "1", "0.10"));
    const before = structuredClone(history);
    allocateCorrectionAmounts(history, { gross: d("2") });
    expect(history).toEqual(before);
  });
});

describe("what a correction leaves at a rate", () => {
  const leaves = (history: CorrectionAmountHistory, back: string) => {
    const [group] = allocateCorrectionAmounts(history, { gross: d(back) }).vatBreakdown;
    const original = history.vatBreakdown[0]!;
    const before = history.consumed;
    return {
      taken: [group!.base, group!.tax],
      left: [
        subtractDecimal(
          subtractDecimal(original.base, sumDecimals(before.map((p) => p.base))),
          group!.base,
        ),
        subtractDecimal(
          subtractDecimal(original.tax, sumDecimals(before.map((p) => p.tax))),
          group!.tax,
        ),
      ],
    };
  };

  it("moves a cent from base to VAT when 0.05 would be left with no VAT at 10%", () => {
    expect(leaves(smallBill("10", "37.00", "33.64", 1), "36.95")).toEqual({
      taken: ["33.60", "3.35"],
      left: ["0.04", "0.01"],
    });
  });

  it("moves a cent from base to VAT when 0.05 would be left with no VAT at 21%", () => {
    expect(leaves(smallBill("21", "10.28", "8.50", 1), "10.23")).toEqual({
      taken: ["8.46", "1.77"],
      left: ["0.04", "0.01"],
    });
  });

  it("moves a cent from VAT to base when 0.01 of VAT would be left on no base", () => {
    expect(leaves(smallBill("21", "28.50", "23.55", 1), "28.49")).toEqual({
      taken: ["23.54", "4.95"],
      left: ["0.01", "0.00"],
    });
  });

  it("leaves a base whose VAT rounds to nothing with no VAT, and nothing after a full give-back", () => {
    expect(leaves(smallBill("10", "37.00", "33.64", 1), "36.98")).toEqual({
      taken: ["33.62", "3.36"],
      left: ["0.02", "0.00"],
    });
    expect(leaves(smallBill("10", "37.00", "33.64", 1), "37.00")).toEqual({
      taken: ["33.64", "3.36"],
      left: ["0.00", "0.00"],
    });
  });

  it("keeps the usual split when the invoice holds no VAT cent to move", () => {
    expect(leaves(smallBill("4", "0.15", "0.15", 1), "0.01")).toEqual({
      taken: ["0.01", "0.00"],
      left: ["0.14", "0.00"],
    });
  });

  it("keeps the usual split when the invoice holds no base cent to move", () => {
    expect(leaves(smallBill("21", "0.02", "0.00", 1), "0.01")).toEqual({
      taken: ["0.00", "0.01"],
      left: ["0.00", "0.01"],
    });
  });

  it("reads what is left after an advance taken off at the same rate", () => {
    const history = smallBill("10", "37.00", "33.64", 1);
    history.consumed.push(part("dish", "10", "10.00", "9.09", "0.91"));
    expect(leaves(history, "26.95")).toEqual({
      taken: ["24.51", "2.44"],
      left: ["0.04", "0.01"],
    });
  });

  it("gives back cent by cent to nothing after an advance whose deduction the invoice re-split", () => {
    // Five €0.37 dishes at 4% (1.80/0.05) less a €1.18 advance (1.13/0.05): the €0.67 left would be
    // 0.67/0.00, which AEAT refuses, so the invoice files 0.64/0.03 and its deduction takes 1.16/0.02.
    const history = smallBill("4", "0.37", "0.36", 5);
    history.consumed = deductionsTaken(
      history.lines.map((dish) => ({ id: dish.id, rate: 400, base: 36, gross: 37 })),
      [{ rate: 400, base: -116, gross: -118 }],
    ).map((piece) => ({
      saleLineId: piece.saleLineId,
      rate: d("4.00"),
      gross: centsToDecimal(piece.gross),
      base: centsToDecimal(piece.base),
      tax: centsToDecimal(piece.gross - piece.base),
    }));
    expect(leaves(history, "0.01")).toEqual({ taken: ["0.00", "0.01"], left: ["0.64", "0.02"] });
    const failures: string[] = [];
    for (let back = 67; back > 0; back--) {
      try {
        const { taken, left } = leaves(history, "0.01");
        if ([...taken, ...left].some((amount) => compareDecimal(amount, d("0")) < 0))
          failures.push(`${back} sign ${taken} ${left}`);
        if (vatSignRefused(left[0]!, left[1]!, d("4"))) failures.push(`${back} refused ${left}`);
      } catch (error) {
        failures.push(`${back} threw ${(error as { code?: string }).code}`);
        break;
      }
      history.consumed = foldByLine([
        ...history.consumed,
        ...allocateCorrectionAmounts(history, { gross: d("0.01") }).allocations,
      ]);
    }
    expect(failures).toEqual([]);
    expect(sumCents(history.consumed)).toBe(185);
  });

  it("over a grid of give-backs at 4, 10 and 21%, never leaves a pair AEAT refuses, never takes a negative amount and stays within the invoice", () => {
    const failures: string[] = [];
    let wouldRefuse = 0;
    let cases = 0;
    for (const rate of ["4", "10", "21"]) {
      for (let sale = 10; sale <= 6000; sale += 547) {
        const gross = d((sale / 100).toFixed(2));
        const base = baseFromGross(gross, d(rate));
        for (let left = 0; left <= Math.min(100, sale); left += 1) {
          for (const first of [0, Math.floor((sale - left) / 2)]) {
            cases += 1;
            const history = smallBill(rate, gross, base, 1);
            if (first > 0) {
              history.consumed.push(
                ...allocateCorrectionAmounts(history, { gross: d((first / 100).toFixed(2)) })
                  .allocations,
              );
            }
            const back = sale - left - first;
            if (back === 0) continue;
            const label = `${gross}@${rate} -${first} -${back}`;
            const { taken, left: rest } = leaves(history, (back / 100).toFixed(2));
            if ([...taken, ...rest].some((amount) => compareDecimal(amount, d("0")) < 0))
              failures.push(`${label} sign ${taken} ${rest}`);
            if (vatSignRefused(rest[0]!, rest[1]!, d(rate)))
              failures.push(`${label} refused ${rest}`);
            const exactBase = subtractDecimal(
              base,
              baseFromGross(d(((sale - left) / 100).toFixed(2)), d(rate)),
            );
            const leftGross = d((left / 100).toFixed(2));
            if (vatSignRefused(exactBase, subtractDecimal(leftGross, exactBase), d(rate)))
              wouldRefuse += 1;
          }
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    expect(cases).toBeGreaterThan(3000);
    // Control: the grid reaches remainders that need the moved cent.
    expect(wouldRefuse).toBeGreaterThan(0);
  });

  it("over line-rounded bills of 2 to 10 lines, priced as a sale prices them, gives back the last cents one at a time without a refused remainder or a negative amount", () => {
    const failures: string[] = [];
    let steps = 0;
    for (const rate of ["4", "10", "21"]) {
      for (let count = 2; count <= 10; count++) {
        for (const unit of [5, 37, 100, 180]) {
          const unitGross = d((unit / 100).toFixed(2));
          const unitBase = baseFromGross(unitGross, d(rate));
          const sale = unit * count;
          for (let left = 0; left <= Math.min(24, sale - 1); left++) {
            const history = pricedAsSale(smallBill(rate, unitGross, unitBase, count));
            const label = `${count}x${unitGross}@${rate} -${sale - left}`;
            let back = sale - left;
            while (back > 0) {
              steps += 1;
              try {
                const { taken, left: rest } = leaves(history, (back / 100).toFixed(2));
                if ([...taken, ...rest].some((amount) => compareDecimal(amount, d("0")) < 0))
                  failures.push(`${label} sign ${taken} ${rest}`);
                if (vatSignRefused(rest[0]!, rest[1]!, d(rate)))
                  failures.push(`${label} refused ${rest}`);
              } catch (error) {
                failures.push(`${label} threw ${(error as { code?: string }).code}`);
                break;
              }
              history.consumed = foldByLine([
                ...history.consumed,
                ...allocateCorrectionAmounts(history, { gross: d((back / 100).toFixed(2)) })
                  .allocations,
              ]);
              back = Math.min(1, sale - sumCents(history.consumed));
            }
            const original = history.vatBreakdown[0]!;
            if (
              compareDecimal(sumDecimals(history.consumed.map((p) => p.base)), original.base) !==
                0 ||
              compareDecimal(sumDecimals(history.consumed.map((p) => p.tax)), original.tax) !== 0
            )
              failures.push(`${label} totals`);
          }
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
    expect(steps).toBeGreaterThan(10000);
  });
});

/** The cent a sale moves from base to VAT on a rate's total (`centToMove`), off the first line. */
function pricedAsSale(history: CorrectionAmountHistory): CorrectionAmountHistory {
  const group = history.vatBreakdown[0]!;
  const cent = centToMove(group.base, addDecimal(group.base, group.tax), group.rate);
  group.base = subtractDecimal(group.base, cent);
  group.tax = addDecimal(group.tax, cent);
  history.lines[0]!.base = subtractDecimal(history.lines[0]!.base, cent);
  return history;
}

function sumCents(consumed: CorrectionAmountHistory["consumed"]): number {
  return Math.round(Number(sumDecimals(consumed.map((p) => p.gross))) * 100);
}

function smallBill(
  rate: string,
  gross: string,
  base: string,
  count: number,
): CorrectionAmountHistory {
  const totalBase = multiplyDecimal(d(base), d(String(count)));
  return {
    lines: Array.from({ length: count }, (_, index) =>
      line(count === 1 ? "dish" : String(index), index + 1, rate, gross, base),
    ),
    vatBreakdown: [
      {
        rate: d(rate),
        base: totalBase,
        tax: subtractDecimal(multiplyDecimal(d(gross), d(String(count))), totalBase),
      },
    ],
    consumed: [],
  };
}

/** A salad on the menu at €10.00 (4%) charged `charged`, and a €2.00 water (21%). */
function discountedSalad(charged: string): CorrectionAmountHistory {
  const base = charged === "5.00" ? "4.81" : "0.96";
  return {
    lines: [line("salad", 1, "4", charged, base, "10.00"), line("water", 2, "21", "2.00", "1.65")],
    vatBreakdown: [
      { rate: d("4"), base: d(base), tax: subtractDecimal(d(charged), d(base)) },
      { rate: d("21"), base: d("1.65"), tax: d("0.35") },
    ],
    consumed: [],
  };
}

/** A €10.00 salad (4%) with €8.00 of it corrected before, and a €2.00 water (21%). */
function correctedSalad(): CorrectionAmountHistory {
  return {
    lines: [line("salad", 1, "4", "10.00", "9.62"), line("water", 2, "21", "2.00", "1.65")],
    vatBreakdown: [
      { rate: d("4"), base: d("9.62"), tax: d("0.38") },
      { rate: d("21"), base: d("1.65"), tax: d("0.35") },
    ],
    consumed: [part("salad", "4", "8.00", "7.69", "0.31")],
  };
}

function foldByLine(
  consumed: CorrectionAmountHistory["consumed"],
): CorrectionAmountHistory["consumed"] {
  const byLine = new Map<string, CorrectionAmountHistory["consumed"][number]>();
  for (const entry of consumed) {
    const sum = byLine.get(entry.saleLineId);
    byLine.set(
      entry.saleLineId,
      sum === undefined
        ? { ...entry }
        : {
            ...sum,
            gross: addDecimal(sum.gross, entry.gross),
            base: addDecimal(sum.base, entry.base),
            tax: addDecimal(sum.tax, entry.tax),
          },
    );
  }
  return [...byLine.values()];
}
