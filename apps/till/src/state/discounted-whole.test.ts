import { describe, expect, it } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import { burgerLine } from "../../test/sent-row-fixtures.js";
import { discountTarget, discountsTakeWhole, heldLinesFree } from "./discounted-whole.js";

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

const croquette = (id: string, lineNo: number): TabLine => ({
  ...burgerLine(id, lineNo),
  name: "Croquettes",
  unitPriceGross: "7.80",
});
const bacon: TabLine = {
  ...burgerLine("bacon", 3),
  name: "Bacon",
  parentLineNo: 2,
  unitPriceGross: "1.50",
};
const c1 = croquette("c-1", 1);
const c2 = croquette("c-2", 2);

describe("heldLinesFree", () => {
  it("is true for a row its own discounts make free, and false with nothing held", () => {
    expect(heldLinesFree([c2], [c2], [held("d", [{ lineId: "c-2", takes: "7.80" }])])).toBe(true);
    expect(heldLinesFree([c2], [c2], [])).toBe(false);
  });

  it("is false for a row only part free, and for the identical row beside the free one", () => {
    const free = held("d", [{ lineId: "c-2", takes: "7.80" }]);
    expect(heldLinesFree([c1], [c1, c2], [free])).toBe(false);
    expect(heldLinesFree([c1, c2], [c1, c2], [held("d", [{ lineId: "c-1", takes: "7.80" }])])).toBe(
      false,
    );
  });

  it("adds every discount on the row's portions and extras, and counts an extra still charged", () => {
    const dish = held("d", [{ lineId: "c-2", takes: "7.80" }]);
    expect(heldLinesFree([c2], [c2, bacon], [dish])).toBe(false);
    expect(
      heldLinesFree([c2], [c2, bacon], [dish, held("e", [{ lineId: "bacon", takes: "1.50" }])]),
    ).toBe(true);
  });

  it("leaves the bill's own discounts out: they are not this row's", () => {
    const bill = held("b", [{ lineId: "c-2", takes: "7.80" }], { kind: "bill" });
    expect(heldLinesFree([c2], [c2], [bill])).toBe(false);
  });
});

describe("discountTarget", () => {
  const names = (line: TabLine) => line.name ?? "";
  const extrasOf = (dishes: TabLine[], lines: TabLine[], discounts: PendingDiscountView[]) =>
    discountTarget(dishes, lines, "Croquettes", names, names, discounts).extras!.map(
      ({ lineId, lineIds }) => lineIds ?? [lineId],
    );

  it("offers each extra that still costs something, leaving out one its own discounts make free", () => {
    const olives: TabLine = { ...bacon, id: "olives", lineNo: 4, unitPriceGross: "0.00" };
    expect(extrasOf([c2], [c2, bacon, olives], [])).toEqual([["bacon"]]);
    const part = held("e", [{ lineId: "bacon", takes: "0.75" }]);
    expect(extrasOf([c2], [c2, bacon], [part])).toEqual([["bacon"]]);
    const whole = held("e", [{ lineId: "bacon", takes: "1.50" }]);
    expect(extrasOf([c2], [c2, bacon], [whole])).toEqual([]);
  });

  it("leaves out an extra of a row of portions only once its discounts make it free on every portion", () => {
    const one = { ...bacon, id: "bacon-1", parentLineNo: 1, lineNo: 5 };
    const two = { ...bacon, id: "bacon-2", parentLineNo: 2, lineNo: 6 };
    const lines = [c1, c2, one, two];
    const freeOn = (lineId: string) => held(lineId, [{ lineId, takes: "1.50" }]);
    expect(extrasOf([c1, c2], lines, [freeOn("bacon-1")])).toEqual([["bacon-1", "bacon-2"]]);
    expect(extrasOf([c1, c2], lines, [freeOn("bacon-1"), freeOn("bacon-2")])).toEqual([]);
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
