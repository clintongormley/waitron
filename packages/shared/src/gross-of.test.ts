import { describe, expect, it } from "vitest";
import { MONEY_SCALE, decimal, divideDecimal, grossOf, multiplyDecimal, toScale } from "./money.js";

describe("grossOf", () => {
  it("multiplies a unit price by an integer-valued quantity to money scale", () => {
    expect(grossOf("1.50", "2.000")).toBe("3.00");
  });

  it("takes a single unit to money scale", () => {
    expect(grossOf("1.50", "1.000")).toBe("1.50");
  });

  it("prices a weight product's fractional quantity", () => {
    expect(grossOf("3.20", "0.320")).toBe("1.02");
  });

  it("keeps the full product scale before the single rounding", () => {
    expect(grossOf("2.005", "1")).toBe("2.01");
  });

  it("rounds a just-under-half product down", () => {
    expect(grossOf("2.004", "1")).toBe("2.00");
  });

  it("takes exact-integer operands to money scale", () => {
    expect(grossOf("5", "3")).toBe("15.00");
  });

  it("stays exact for a value a JS float multiply would corrupt", () => {
    // 0.1 × 3 is 0.30000000000000004 in IEEE 754.
    expect(grossOf("0.10", "3")).toBe("0.30");
  });

  it("validates each operand through `decimal`, rejecting a non-decimal string", () => {
    expect(() => grossOf("abc", "1")).toThrow();
  });

  describe("per the quantity a price buys", () => {
    const perPriceQuantity = (unitPrice: string, quantity: string, priceQuantity: string) =>
      divideDecimal(
        multiplyDecimal(decimal(unitPrice), decimal(quantity)),
        decimal(priceQuantity),
        MONEY_SCALE,
      );

    it.each([
      ["1.20", "0.500", "0.100", "6.00"],
      ["1.20", "0.333", "0.100", "4.00"],
      ["1.20", "50.000", "50.000", "1.20"],
      ["0.99", "0.125", "0.250", "0.50"],
      ["-0.99", "0.125", "0.250", "-0.50"],
    ])("prices %s for %s at a price per %s as the box's line total", (unit, qty, per, gross) => {
      expect(grossOf(unit, qty, per)).toBe(gross);
      expect(grossOf(unit, qty, per)).toBe(perPriceQuantity(unit, qty, per));
    });

    it.each([
      ["2.005", "1"],
      ["-2.005", "1"],
      ["2.004", "1"],
      ["6.60", "0.010"],
      ["0.10", "3"],
      ["5", "3"],
    ])("gives %s × %s the same with no quantity named or a price per 1", (unit, qty) => {
      const before = toScale(multiplyDecimal(decimal(unit), decimal(qty)), MONEY_SCALE);
      expect(grossOf(unit, qty)).toBe(before);
      expect(grossOf(unit, qty, "1")).toBe(before);
      expect(grossOf(unit, qty, "1.000")).toBe(before);
      expect(perPriceQuantity(unit, qty, "1")).toBe(before);
    });

    it("refuses a price quantity of zero", () => {
      expect(() => grossOf("1.20", "1", "0")).toThrow();
    });
  });
});
