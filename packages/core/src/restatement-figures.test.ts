import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import { recordCheckRefuses, restate } from "./restatement-figures.js";
import type { Figures } from "./restatement-figures.js";

function figures(total: string, rates: [string, string, string][]): Figures {
  return {
    total: decimal(total),
    vatBreakdown: rates.map(([rate, base, tax]) => ({
      rate: decimal(rate),
      base: decimal(base),
      tax: decimal(tax),
    })),
  };
}

describe("restate", () => {
  it("adds the change to the replaced figures at each rate", () => {
    expect(
      restate(
        figures("9.00", [["10.00", "8.18", "0.82"]]),
        figures("-3.00", [["10.00", "-2.73", "-0.27"]]),
      ),
    ).toEqual(figures("6.00", [["10.00", "5.45", "0.55"]]));
  });

  it("drops a rate whose base and VAT both end at zero", () => {
    expect(
      restate(
        figures("9.63", [
          ["10.00", "5.45", "0.55"],
          ["21.00", "3.00", "0.63"],
        ]),
        figures("-3.63", [["21.00", "-3.00", "-0.63"]]),
      ),
    ).toEqual(figures("6.00", [["10.00", "5.45", "0.55"]]));
  });

  it("keeps a rate whose VAT ends at zero while its base does not", () => {
    expect(
      restate(
        figures("1.10", [["10.00", "1.00", "0.10"]]),
        figures("-0.10", [["10.00", "0.00", "-0.10"]]),
      ),
    ).toEqual(figures("1.00", [["10.00", "1.00", "0.00"]]));
  });

  it("keeps a rate whose base ends at zero while its VAT does not", () => {
    expect(
      restate(
        figures("0.10", [["10.00", "0.09", "0.01"]]),
        figures("-0.09", [["10.00", "-0.09", "0.00"]]),
      ),
    ).toEqual(figures("0.01", [["10.00", "0.00", "0.01"]]));
  });

  it("matches rates by value, not by how they are written", () => {
    expect(
      restate(
        figures("9.00", [["10", "8.18", "0.82"]]),
        figures("-3.00", [["10.00", "-2.73", "-0.27"]]),
      ),
    ).toEqual(figures("6.00", [["10", "5.45", "0.55"]]));
  });

  it("adds a rate the replaced figures lack after the replaced rates", () => {
    expect(
      restate(
        figures("9.00", [["10.00", "8.18", "0.82"]]),
        figures("1.21", [["21.00", "1.00", "0.21"]]),
      ),
    ).toEqual(
      figures("10.21", [
        ["10.00", "8.18", "0.82"],
        ["21.00", "1.00", "0.21"],
      ]),
    );
  });
});

describe("recordCheckRefuses", () => {
  const refuses = (total: string, rates: [string, string, string][]) =>
    recordCheckRefuses(figures(total, rates));

  it("refuses no VAT on a base whose VAT rounds to a cent, and passes one whose VAT rounds to none", () => {
    expect(refuses("0.05", [["10.00", "0.05", "0.00"]])).toBe(true);
    expect(refuses("0.04", [["10.00", "0.04", "0.00"]])).toBe(false);
    expect(refuses("-0.05", [["10.00", "-0.05", "0.00"]])).toBe(true);
    expect(refuses("0.03", [["21.00", "0.03", "0.00"]])).toBe(true);
    expect(refuses("0.02", [["21.00", "0.02", "0.00"]])).toBe(false);
  });

  it("refuses VAT on no base, and base and VAT of opposite signs", () => {
    expect(refuses("0.01", [["10.00", "0.00", "0.01"]])).toBe(true);
    expect(refuses("0.09", [["10.00", "0.10", "-0.01"]])).toBe(true);
    expect(refuses("-0.09", [["10.00", "-0.10", "0.01"]])).toBe(true);
    expect(refuses("-0.11", [["10.00", "-0.10", "-0.01"]])).toBe(false);
  });

  it("refuses VAT more than 10.00 from base times rate as the record check computes it in floating point", () => {
    // exactly 10.00 off, but 10.000000000000007 in floating point
    expect(refuses("-1913.48", [["4.00", "-1849.50", "-63.98"]])).toBe(true);
    expect(refuses("110.00", [["10.00", "100.00", "10.00"]])).toBe(false);
    expect(refuses("120.00", [["10.00", "100.00", "20.00"]])).toBe(false);
    expect(refuses("120.01", [["10.00", "100.00", "20.01"]])).toBe(true);
    expect(refuses("-120.00", [["10.00", "-100.00", "-20.00"]])).toBe(false);
    expect(refuses("-120.01", [["10.00", "-100.00", "-20.01"]])).toBe(true);
    expect(refuses("22.10", [["21.00", "10.00", "12.10"]])).toBe(false);
    expect(refuses("22.15", [["21.00", "10.04", "12.11"]])).toBe(true);
  });

  it("with an inclusive tolerance, refuses VAT exactly 10.00 from base times rate too", () => {
    const inclusive = (total: string, rates: [string, string, string][]) =>
      recordCheckRefuses(figures(total, rates), { inclusiveTolerance: true });
    expect(inclusive("120.00", [["10.00", "100.00", "20.00"]])).toBe(true);
    expect(inclusive("-120.00", [["10.00", "-100.00", "-20.00"]])).toBe(true);
    expect(inclusive("22.10", [["21.00", "10.00", "12.10"]])).toBe(true);
    expect(inclusive("119.99", [["10.00", "100.00", "19.99"]])).toBe(false);
    expect(inclusive("0.05", [["10.00", "0.05", "0.00"]])).toBe(true);
    expect(inclusive("0.04", [["10.00", "0.04", "0.00"]])).toBe(false);
  });

  it("refuses a total of 100,000,000.00 or more either side of zero", () => {
    const at = (total: string) => refuses(total, []);
    expect(at("99999999.99")).toBe(false);
    expect(at("100000000.00")).toBe(true);
    expect(at("-100000000.00")).toBe(true);
  });

  it("refuses when any one rate would be refused", () => {
    expect(
      refuses("12.15", [
        ["10.00", "11.00", "1.10"],
        ["21.00", "0.05", "0.00"],
      ]),
    ).toBe(true);
  });
});
