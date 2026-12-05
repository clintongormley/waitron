import { describe, expect, it } from "vitest";
import { cashCheck } from "./cash-pay.js";

describe("cashCheck", () => {
  it.each([
    ["", "80.52", { valid: false, short: false, change: null }],
    ["0", "80.52", { valid: false, short: false, change: null }],
    ["50", "80.52", { valid: true, short: true, change: null }],
    ["80.52", "80.52", { valid: true, short: false, change: "0.00" }],
    ["90", "80.52", { valid: true, short: false, change: "9.48" }],
    ["90.00", "80.52", { valid: true, short: false, change: "9.48" }],
    ["05,50", "5.00", { valid: true, short: false, change: "0.50" }],
    ["05,50", "6.00", { valid: true, short: true, change: null }],
    ["1,234.56", "5.00", { valid: false, short: false, change: null }],
    ["abc", "5.00", { valid: false, short: false, change: null }],
    ["90", null, { valid: true, short: false, change: null }],
    ["90", "", { valid: true, short: false, change: null }],
  ] as const)("checks %j handed over against %j due", (tendered, due, expected) => {
    expect(cashCheck(tendered, due)).toEqual(expected);
  });
});
