import { describe, expect, it } from "vitest";

import { isProductPrice } from "./price-limits.js";

describe("isProductPrice", () => {
  it.each(["0", "0.50", "9999999999.99"])("accepts %s", (text) => {
    expect(isProductPrice(text)).toBe(true);
  });

  it.each(["007", "1.234", "-1", "10000000000"])("refuses %s", (text) => {
    expect(isProductPrice(text)).toBe(false);
  });
});
