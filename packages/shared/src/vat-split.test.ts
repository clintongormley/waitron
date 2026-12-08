import { describe, expect, it } from "vitest";
import { decimal } from "./money.js";
import { vatSignRefused } from "./vat-split.js";

describe("vatSignRefused — AEAT's sign rule for one rate's base and VAT", () => {
  const refused = (base: string, tax: string, rate: string) =>
    vatSignRefused(decimal(base), decimal(tax), decimal(rate));

  it("refuses VAT 0.00 on a base whose VAT does not round to 0.00", () => {
    expect(refused("0.05", "0.00", "10.00")).toBe(true);
    expect(refused("-0.05", "0.00", "10.00")).toBe(true);
    expect(refused("0.13", "0.00", "4.00")).toBe(true);
  });

  it("accepts VAT 0.00 on a base whose VAT rounds to 0.00, and 0.00 on 0.00", () => {
    expect(refused("0.04", "0.00", "10.00")).toBe(false);
    expect(refused("-0.04", "0.00", "10.00")).toBe(false);
    expect(refused("0.12", "0.00", "4.00")).toBe(false);
    expect(refused("5.00", "0.00", "0.00")).toBe(false);
    expect(refused("0.00", "0.00", "21.00")).toBe(false);
  });

  it("refuses VAT on a 0.00 base", () => {
    expect(refused("0.00", "0.01", "10.00")).toBe(true);
    expect(refused("0.00", "-0.01", "10.00")).toBe(true);
  });

  it("refuses a base and VAT of opposite signs, and accepts matching signs", () => {
    expect(refused("0.03", "-0.03", "10.00")).toBe(true);
    expect(refused("-0.03", "0.03", "10.00")).toBe(true);
    expect(refused("-27.27", "-2.73", "10.00")).toBe(false);
    expect(refused("27.27", "2.73", "10.00")).toBe(false);
  });
});
