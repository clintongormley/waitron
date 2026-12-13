import { describe, expect, it } from "vitest";
import { decimalToCents } from "@waitron/shared";
import {
  lineGross,
  workOutBillDiscounts,
  type BillDiscountLine,
  type PendingBillDiscount,
} from "./bill-discounts.js";

const DISHES = 1000;

/** `DISHES` bound dishes, Free on each: all one order line's portions, or each its own line. */
function freeOnEach(oneLine: boolean): [BillDiscountLine[], PendingBillDiscount[]] {
  const lines = Array.from({ length: DISHES }, (_, at): BillDiscountLine => {
    const row = { quantity: 1000, priceQuantity: 1000, unit: 450 };
    return {
      ...row,
      id: `L${at}`,
      lineNo: at + 1,
      parentLineId: null,
      setMenuLineId: null,
      unitPrecision: 0,
      lineTotal: decimalToCents(lineGross(row, row.quantity)),
      portion: { group: oneLine ? "soup" : `soup-${at}`, ordinal: oneLine ? at : 0 },
    };
  });
  const discounts = lines.map(({ id }, at): PendingBillDiscount => ({
    id: `D${at}`,
    target: { kind: "line", lineId: id },
    action: "comp",
    percentBp: null,
    amount: null,
    origin: "given",
    position: at,
  }));
  return [lines, discounts];
}

/** The fastest of three runs, in milliseconds. */
function fastest(oneLine: boolean): number {
  const [lines, discounts] = freeOnEach(oneLine);
  const runs = Array.from({ length: 3 }, () => {
    const started = performance.now();
    workOutBillDiscounts(lines, discounts);
    return performance.now() - started;
  });
  return Math.min(...runs);
}

describe("workOutBillDiscounts' speed on one order line of many dishes", () => {
  it("frees each dish of one line in under 3 times as long as the same dishes on separate lines", () => {
    const separate = fastest(false);
    const oneLine = fastest(true);
    expect(oneLine / separate, `one line ${oneLine} ms, separate ${separate} ms`).toBeLessThan(3);
  });
});
