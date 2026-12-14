import { describe, expect, it } from "vitest";
import {
  chosenGuestTip,
  customGuestShort,
  customGuestTip,
  guestTipAmount,
  guestTipLeavable,
  guestTipShown,
  guestTipOptions,
} from "./guest-tip.js";

describe("the guest's tip choices", () => {
  it("offers 5, 10 and 15% of a €73.20 bill as €3.66, €7.32 and €10.98", () => {
    expect(guestTipOptions("73.20")).toEqual([
      { percent: 5, amount: "3.66" },
      { percent: 10, amount: "7.32" },
      { percent: 15, amount: "10.98" },
    ]);
  });

  it("uses the supplied decimal rate and rounds only the resulting amount", () => {
    expect(guestTipOptions("4.04", ["12.5"])).toEqual([{ percent: 12.5, amount: "0.51" }]);
  });

  it("rounds a half cent away from zero: 5, 10 and 15% of €0.10, and 15% of €4.10", () => {
    expect(guestTipOptions("0.10")).toEqual([
      { percent: 5, amount: "0.01" },
      { percent: 10, amount: "0.01" },
      { percent: 15, amount: "0.02" },
    ]);
    expect(guestTipAmount("4.10", 15)).toBe("0.62");
  });

  it("counts a percentage that comes to €0.00 as no tip: 5% of €0.09, but not 10%", () => {
    expect(guestTipAmount("0.09", 5)).toBe("0.00");
    expect(chosenGuestTip("0.09", 5)).toBeNull();
    expect(chosenGuestTip("0.09", 10)).toBe("0.01");
  });

  it("leaves out a percentage that comes to €0.00: 5% of €0.09, and all three of €0.03", () => {
    expect(guestTipOptions("0.09")).toEqual([
      { percent: 10, amount: "0.01" },
      { percent: 15, amount: "0.01" },
    ]);
    expect(guestTipOptions("0.03")).toEqual([]);
  });

  it("offers a tip on a positive or loading total, even if no rate rounds up", () => {
    expect(guestTipLeavable("0.03")).toBe(true);
    expect(guestTipLeavable(null)).toBe(true);
    expect(guestTipLeavable("0.00")).toBe(false);
    expect(guestTipLeavable("-0.01")).toBe(false);
  });

  it("offers the tip while the total is being read, never on a failed read, a missing bill or a payment that cannot take one", () => {
    expect(guestTipShown({ total: null, failed: false }, true)).toBe(true);
    expect(guestTipShown({ total: "39.15", failed: false }, true)).toBe(true);
    expect(guestTipShown({ total: null, failed: true }, true)).toBe(false);
    expect(guestTipShown({ total: "39.15", failed: true }, true)).toBe(false);
    expect(guestTipShown({ total: "0.00", failed: false }, true)).toBe(false);
    expect(guestTipShown(null, true)).toBe(false);
    expect(guestTipShown({ total: "39.15", failed: false }, false)).toBe(false);
  });

  it("shows no amounts and keeps Done off while the total is unknown", () => {
    expect(guestTipOptions(null)).toEqual([
      { percent: 5, amount: null },
      { percent: 10, amount: null },
      { percent: 15, amount: null },
    ]);
    expect(guestTipAmount(null, 10)).toBeNull();
    expect(chosenGuestTip(null, 10)).toBeNull();
  });

  it("allows Done only once a percentage is chosen and the total is known", () => {
    expect(chosenGuestTip("73.20", null)).toBeNull();
    expect(chosenGuestTip("73.20", 10)).toBe("7.32");
    expect(guestTipAmount("73.20", null)).toBeNull();
  });

  it("gives each percentage's amount for two different totals", () => {
    expect(guestTipAmount("73.20", 10)).toBe("7.32");
    expect(guestTipAmount("80.00", 10)).toBe("8.00");
    expect(guestTipOptions("80.00").map((option) => option.amount)).toEqual([
      "4.00",
      "8.00",
      "12.00",
    ]);
  });
});

describe("the guest's custom amount", () => {
  it("makes the tip what a typed total is above the bill: €80.00 on €73.20 is €6.80", () => {
    expect(customGuestTip("73.20", "80.00")).toEqual({ tip: "6.80" });
    expect(customGuestTip("73.20", "80")).toEqual({ tip: "6.80" });
    expect(customGuestTip("73.20", "73.21")).toEqual({ tip: "0.01" });
  });

  it("allows Done at the bill with no tip, and refuses it below the bill", () => {
    expect(customGuestTip("73.20", "73.20")).toEqual({ tip: null });
    expect(customGuestTip("73.20", "73.2")).toEqual({ tip: null });
    expect(customGuestTip("73.20", "73.19")).toBeNull();
    expect(customGuestTip("73.20", "0")).toBeNull();
  });

  it("refuses Done while nothing is typed, the entry is not an amount, or the total is unknown", () => {
    expect(customGuestTip("73.20", "")).toBeNull();
    expect(customGuestTip("73.20", "8.0.0")).toBeNull();
    expect(customGuestTip(null, "80.00")).toBeNull();
  });

  it("takes any total the till's amount field holds, nine whole digits, and none longer", () => {
    expect(customGuestTip("73.20", "1000000.00")).toEqual({ tip: "999926.80" });
    expect(customGuestTip("73.20", "999999999.99")).toEqual({ tip: "999999926.79" });
    expect(customGuestTip("73.20", "1000000000.00")).toBeNull();
  });

  it("calls a typed amount short only when it is an amount below a known bill", () => {
    expect(customGuestShort("73.20", "73.19")).toBe(true);
    expect(customGuestShort("73.20", "0")).toBe(true);
    expect(customGuestShort("73.20", "73.2")).toBe(false);
    expect(customGuestShort("73.20", "80")).toBe(false);
    expect(customGuestShort("73.20", "")).toBe(false);
    expect(customGuestShort("73.20", "8.0.0")).toBe(false);
    expect(customGuestShort("73.20", "7.")).toBe(false);
    expect(customGuestShort(null, "1")).toBe(false);
  });

  it("keeps the typed total when the bill changes, turning Done off once the bill is above it", () => {
    const typed = "80.00";
    expect(customGuestTip("73.20", typed)).toEqual({ tip: "6.80" });
    expect(customGuestTip("80.00", typed)).toEqual({ tip: null });
    expect(customGuestTip("82.50", typed)).toBeNull();
  });
});
