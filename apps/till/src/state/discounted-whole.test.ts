import { describe, expect, it } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import type { AdjustTarget } from "../widgets/adjustment-dialog.js";
import { discountsTakeTarget, discountsTakeWhole } from "./discounted-whole.js";

const held = (
  id: string,
  lines: PendingDiscountView["lines"],
  target: PendingDiscountView["target"] = { kind: "line", lineId: lines[0]!.lineId },
): PendingDiscountView => ({
  id,
  lines,
  target,
  action: "comp",
  percentBp: null,
  amount: null,
  takes: "0",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
});

const croquettes = (over: Partial<AdjustTarget> = {}): AdjustTarget => ({
  lineId: "c-2",
  name: "Croquettes",
  quantity: "1",
  total: "7.80",
  unitTotal: "7.80",
  ...over,
});

describe("discountsTakeTarget", () => {
  it("is true for a row its own discounts make free, and false with nothing held", () => {
    expect(discountsTakeTarget([held("d", [{ lineId: "c-2", takes: "7.80" }])], croquettes())).toBe(
      true,
    );
    expect(discountsTakeTarget([], croquettes())).toBe(false);
  });

  it("is false for a row only part free, and for the identical row beside the free one", () => {
    const free = held("d", [{ lineId: "c-2", takes: "7.80" }]);
    expect(discountsTakeTarget([free], croquettes({ lineId: "c-1" }))).toBe(false);
    expect(
      discountsTakeTarget(
        [held("d", [{ lineId: "c-1", takes: "7.80" }])],
        croquettes({ lineId: "c-1", lineIds: ["c-1", "c-2"], quantity: "2", total: "15.60" }),
      ),
    ).toBe(false);
  });

  it("adds every discount on the row's portions and extras, and counts an extra still charged", () => {
    const withBacon = croquettes({
      total: "9.30",
      extras: [{ ...croquettes(), lineId: "bacon", name: "Bacon", total: "1.50" }],
    });
    const dish = held("d", [{ lineId: "c-2", takes: "7.80" }]);
    expect(discountsTakeTarget([dish], withBacon)).toBe(false);
    expect(
      discountsTakeTarget([dish, held("e", [{ lineId: "bacon", takes: "1.50" }])], withBacon),
    ).toBe(true);
  });

  it("leaves the bill's own discounts out: they are not this row's", () => {
    const bill = held("b", [{ lineId: "c-2", takes: "7.80" }], { kind: "bill" });
    expect(discountsTakeTarget([bill], croquettes())).toBe(false);
  });
});

describe("discountsTakeWhole", () => {
  it("adds the row's lines named, extras among them, against the row's price", () => {
    const discounts = [
      held("d", [{ lineId: "c-2", takes: "7.80" }]),
      held("e", [{ lineId: "bacon", takes: "1.50" }]),
    ];
    expect(discountsTakeWhole(discounts, ["c-2", "bacon"], "9.30")).toBe(true);
    expect(discountsTakeWhole(discounts, ["c-2"], "9.30")).toBe(false);
  });
});
