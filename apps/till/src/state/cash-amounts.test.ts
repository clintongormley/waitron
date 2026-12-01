import { expect, it } from "vitest";
import { cashTyped, roundCashAmounts } from "./cash-amounts.js";

it.each([
  ["80.52", ["85.00", "90.00", "100.00"]],
  ["73.20", ["75.00", "80.00", "100.00"]],
  ["90.01", ["95.00", "100.00", "150.00"]],
  ["95.00", ["100.00", "150.00", "200.00"]],
  ["99.99", ["100.00", "150.00", "200.00"]],
  ["195.50", ["200.00", "250.00", "300.00"]],
  ["0.40", ["5.00", "10.00", "20.00"]],
])("offers %s paid in cash as the next amounts up", (amount, offered) => {
  expect(roundCashAmounts(amount)).toEqual(offered);
});

it("takes nine whole digits and two decimals, and no more", () => {
  expect(cashTyped("123456789")).toBe(true);
  expect(cashTyped("1234567890")).toBe(false);
  expect(cashTyped("12.34")).toBe(true);
  expect(cashTyped("12.")).toBe(true);
  expect(cashTyped("12.345")).toBe(false);
  expect(cashTyped("")).toBe(true);
});
