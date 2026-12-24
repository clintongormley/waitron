import { expect, it } from "vitest";
import { TAX_OFFICE_NUMBER_PATTERNS } from "./tax-office-numbers.js";

it("accepts unsigned rates of up to three digits with optional hundredths", () => {
  const { rate } = TAX_OFFICE_NUMBER_PATTERNS;
  for (const text of ["0", "1.5", "999.99"]) expect(text).toMatch(rate);
  for (const text of ["-1", "01", "1000", "1.", "1.234", "a1", "1a", "1.a"])
    expect(text).not.toMatch(rate);
});

it("accepts signed amounts of up to ten digits with optional hundredths", () => {
  const { amount } = TAX_OFFICE_NUMBER_PATTERNS;
  for (const text of ["0", "1.5", "-9999999999.99"]) expect(text).toMatch(amount);
  for (const text of ["01", "10000000000", "1.", "1.234", "a1", "1a", "1.a"])
    expect(text).not.toMatch(amount);
});
