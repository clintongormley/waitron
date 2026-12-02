import { describe, expect, it } from "vitest";
import { receiptGrosses } from "./filed-grosses.js";

describe("receiptGrosses", () => {
  it("gives the last row at a rate with no stored gross what its band leaves after the others", () => {
    const grosses = receiptGrosses(
      [
        { id: "a", lineTotal: 105, lineGross: null, vatRate: 1000 },
        { id: "b", lineTotal: 195, lineGross: null, vatRate: 1000 },
        { id: "c", lineTotal: 300, lineGross: 363, vatRate: 2100 },
      ],
      [
        { rate: "10.00", base: "3.00", tax: "0.30" },
        { rate: "21.00", base: "3.00", tax: "0.63" },
      ],
    );
    // a: 1.05 and its 10%, 0.11; b: the band's 3.30 less a's 1.16, not its own 1.95 and 0.20.
    expect(Object.fromEntries(grosses)).toEqual({ a: "1.16", b: "2.14", c: "3.63" });
  });
});
