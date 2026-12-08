import { describe, expect, it } from "vitest";
import { decimal } from "./money.js";
import { splitGross, vatSignRefused } from "./vat-split.js";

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

describe("splitGross — a gross amount's base and VAT, with the one-cent rule (D11)", () => {
  it("splits a lone €0.05 at 10% as 0.04 + 0.01, and -€0.05 as -0.04 + -0.01", () => {
    expect(splitGross(decimal("0.05"), decimal("10.00"))).toEqual({ base: "0.04", tax: "0.01" });
    expect(splitGross(decimal("-0.05"), decimal("10.00"))).toEqual({
      base: "-0.04",
      tax: "-0.01",
    });
  });

  it("splits €0.13 at 4% as 0.12 + 0.01", () => {
    expect(splitGross(decimal("0.13"), decimal("4.00"))).toEqual({ base: "0.12", tax: "0.01" });
  });

  it("moves no cent where the plain split already carries VAT, or its VAT rounds to nothing", () => {
    expect(splitGross(decimal("1.00"), decimal("21.00"))).toEqual({ base: "0.83", tax: "0.17" });
    expect(splitGross(decimal("0.04"), decimal("10.00"))).toEqual({ base: "0.04", tax: "0.00" });
  });
});
