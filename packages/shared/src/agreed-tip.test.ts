import { describe, expect, it } from "vitest";
import { agreedTipLeft, agreedTipShare } from "./agreed-tip.js";
import { decimal } from "./money.js";

const d = decimal;

describe("a tip agreed for the whole table", () => {
  it("is divided by the guests left, rounded up to the cent", () => {
    expect(agreedTipShare(d("10.00"), d("0.00"), 3)).toBe("3.34");
    expect(agreedTipShare(d("10.00"), d("3.34"), 2)).toBe("3.33");
    expect(agreedTipShare(d("10.00"), d("6.67"), 1)).toBe("3.33");
  });

  it("offers nothing once it is paid, more than paid, or no guest is left", () => {
    expect(agreedTipShare(d("10.00"), d("10.00"), 2)).toBeNull();
    expect(agreedTipShare(d("10.00"), d("12.00"), 2)).toBeNull();
    expect(agreedTipShare(d("10.00"), d("0.00"), 0)).toBeNull();
  });

  it("leaves what has not been paid of it", () => {
    expect(agreedTipLeft(d("10.00"), d("6.00"))).toBe("4.00");
    expect(agreedTipLeft(d("10.00"), d("10.00"))).toBeNull();
  });
});
