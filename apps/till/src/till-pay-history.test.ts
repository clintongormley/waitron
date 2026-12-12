import { describe, expect, it } from "vitest";
import type { PayStep } from "./till-history-steps.js";
import { showsPay } from "./till-pay-history.js";

describe("showsPay", () => {
  const route = "floor/table/t4/bill/wo-4/payment/pay";
  const pay: PayStep = { epoch: "e1", index: 7, route, parent: 6, phase: "pay" };

  it.each([
    ["Pay's own entry", 7, 0],
    ["a window's step two entries above Pay", 9, 2],
    ["a window's step whose page is below Pay, Pay's entry between them", 8, 3],
  ])("counts %s", (_, index, shown) => {
    expect(showsPay(pay, { epoch: "e1", index }, shown, route)).toBe(true);
  });

  it.each([
    ["an entry above Pay showing no window", 8, 0, "e1", route],
    ["a window's step whose page is above Pay", 9, 1, "e1", route],
    ["Pay's index showing window steps", 7, 2, "e1", route],
    ["a window's step below Pay", 6, 1, "e1", route],
    ["a window's step whose page and entry are both below Pay", 6, 3, "e1", route],
    ["a window's step over another bill's Pay", 8, 1, "e1", "floor/table/t4/bill/wo-5/payment/pay"],
    ["a window's step over Pay in another history", 8, 1, "e2", route],
  ])("does not count %s", (_, index, shown, epoch, shownRoute) => {
    expect(showsPay(pay, { epoch, index }, shown, shownRoute)).toBe(false);
  });

  it("counts nothing without a Pay or a position", () => {
    expect(showsPay(undefined, { epoch: "e1", index: 7 }, 0, route)).toBe(false);
    expect(showsPay(pay, undefined, 0, route)).toBe(false);
  });
});
