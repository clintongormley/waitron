import { describe, expect, it } from "vitest";
import { guestTipAmount, guestTipOptions } from "./guest-tip.js";

describe("guestTipOptions", () => {
  it("offers 5, 10 and 15 percent of the bill", () => {
    expect(guestTipOptions("73.20")).toEqual([
      { percent: 5, amount: "3.66" },
      { percent: 10, amount: "7.32" },
      { percent: 15, amount: "10.98" },
    ]);
  });

  it("puts an agreed percentage in order among the venue's own", () => {
    expect(guestTipOptions("50.00", ["5", "10", "12.5"], 8)).toEqual([
      { percent: 5, amount: "2.50" },
      { percent: 8, amount: "4.00" },
      { percent: 10, amount: "5.00" },
      { percent: 12.5, amount: "6.25" },
    ]);
  });

  it("offers an agreed percentage once when the venue already offers it", () => {
    expect(guestTipOptions("50.00", ["5", "10"], 10).map(({ percent }) => percent)).toEqual([
      5, 10,
    ]);
  });

  it("leaves out a percentage that comes to nothing", () => {
    expect(guestTipOptions("0.05")).toEqual([
      { percent: 10, amount: "0.01" },
      { percent: 15, amount: "0.01" },
    ]);
  });

  it("keeps every percentage, without an amount, while the bill's total is unknown", () => {
    expect(guestTipOptions(null, ["5", "10"], 7)).toEqual([
      { percent: 5, amount: null },
      { percent: 7, amount: null },
      { percent: 10, amount: null },
    ]);
  });
});

it.each([
  ["4.10", 15, "0.62"],
  ["4.09", 15, "0.61"],
  ["73.20", null, null],
  [null, 10, null],
])("works out the tip on %s at %s percent as %s", (total, percent, tip) => {
  expect(guestTipAmount(total, percent)).toBe(tip);
});
