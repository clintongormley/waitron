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

/** The fastest of seven runs of each shape, the two taken in turn so a burst of load slows both. */
function fastest(): { oneLine: number; separate: number } {
  const shapes = [freeOnEach(true), freeOnEach(false)] as const;
  const best = [Infinity, Infinity];
  for (let run = 0; run < 7; run += 1) {
    shapes.forEach(([lines, discounts], shape) => {
      const started = performance.now();
      workOutBillDiscounts(lines, discounts);
      best[shape] = Math.min(best[shape]!, performance.now() - started);
    });
  }
  return { oneLine: best[0]!, separate: best[1]! };
}

describe("workOutBillDiscounts' speed on one order line of many dishes", () => {
  it("frees each dish of one line in under 4.5 times as long as the same dishes on separate lines", () => {
    const { oneLine, separate } = fastest();
    expect(oneLine / separate, `one line ${oneLine} ms, separate ${separate} ms`).toBeLessThan(4.5);
  });
});
