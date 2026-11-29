import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import { restate } from "./restatement-figures.js";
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
