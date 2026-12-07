import { describe, expect, it } from "vitest";
import { GUEST_TIP_PERCENTS, guestTipAmount, guestTipDone, guestTipOptions } from "./guest-tip.js";

describe("the guest's tip choices", () => {
  it("offers 5, 10 and 15% of a €73.20 bill as €3.66, €7.32 and €10.98", () => {
    expect(GUEST_TIP_PERCENTS).toEqual([5, 10, 15]);
    expect(guestTipOptions("73.20")).toEqual([
      { percent: 5, amount: "3.66" },
      { percent: 10, amount: "7.32" },
      { percent: 15, amount: "10.98" },
    ]);
  });

  it("rounds a half cent away from zero: 5% of €0.10 is €0.01", () => {
    expect(guestTipOptions("0.10")[0]).toEqual({ percent: 5, amount: "0.01" });
    expect(guestTipAmount("0.10", 5)).toBe("0.01");
  });

  it("shows no amounts and keeps Done off while the total is unknown", () => {
    expect(guestTipOptions(null)).toEqual([
      { percent: 5, amount: null },
      { percent: 10, amount: null },
      { percent: 15, amount: null },
    ]);
    expect(guestTipAmount(null, 10)).toBeNull();
    expect(guestTipDone(null, 10)).toBe(false);
  });

  it("allows Done only once a percentage is chosen and the total is known", () => {
    expect(guestTipDone("73.20", null)).toBe(false);
    expect(guestTipDone("73.20", 10)).toBe(true);
    expect(guestTipAmount("73.20", null)).toBeNull();
  });

  it("works the chosen percentage out again on a bill that changes", () => {
    expect(guestTipAmount("73.20", 10)).toBe("7.32");
    expect(guestTipAmount("80.00", 10)).toBe("8.00");
    expect(guestTipOptions("80.00").map((option) => option.amount)).toEqual([
      "4.00",
      "8.00",
      "12.00",
    ]);
  });
});
