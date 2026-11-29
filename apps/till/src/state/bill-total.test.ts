import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import { openBillTotal } from "./bill-total.js";

const linesSum = decimal("20.00");

describe("openBillTotal", () => {
  it("takes the box's total for an open bill read at the lines' revision", () => {
    const shown = { status: "open", total: "18.00", revision: 7 } as const;
    expect(openBillTotal(linesSum, shown, 7)).toBe("18.00");
  });

  it("keeps the lines' sum when the bill was read at another revision than the lines", () => {
    const shown = { status: "open", total: "18.00", revision: 8 } as const;
    expect(openBillTotal(linesSum, shown, 7)).toBe("20.00");
  });

  it("keeps the lines' sum when the screen has no bill for the order", () => {
    expect(openBillTotal(linesSum, undefined, 7)).toBe("20.00");
  });

  it("keeps the lines' sum for a bill that is no longer open", () => {
    for (const status of ["placed", "settled", "abandoned"] as const)
      expect(openBillTotal(linesSum, { status, total: "18.00", revision: 7 }, 7)).toBe("20.00");
  });
});
