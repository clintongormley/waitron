import { describe, expect, it } from "vitest";
import { formatAmount, formatMoney, formatVatRate } from "./receipt-money.js";

describe("formatMoney", () => {
  it("separates the amount from the euro sign with an ASCII space", () => {
    const s = formatMoney("12.50", "es-ES");
    expect(s).toBe("12,50 €");
    expect(s.charCodeAt(5)).toBe(0x20);
  });

  it("prints a negative amount with the ASCII hyphen-minus in every receipt language", () => {
    for (const locale of ["es-ES", "ca-ES", "gl-ES", "eu-ES"])
      expect(formatMoney("-2.00", locale), locale).toBe("-2,00 €");
  });
});

it.each([
  ["en-GB", "-€2.00", "−€2.00", "-2.00", "−2.00"],
  ["es-ES", "-2,00 €", "−2,00 €", "-2,00", "−2,00"],
  ["eu-ES", "-2,00 €", "−2,00 €", "-2,00", "−2,00"],
])("uses the paper's negative sign in %s", (locale, rollMoney, a4Money, rollAmount, a4Amount) => {
  expect(formatMoney("-2.00", locale, "roll")).toBe(rollMoney);
  expect(formatAmount("-2.00", locale, "roll")).toBe(rollAmount);
  expect(formatMoney("-2.00", locale, "a4")).toBe(a4Money);
  expect(formatAmount("-2.00", locale, "a4")).toBe(a4Amount);
});

describe("formatVatRate", () => {
  it.each([
    ["10.00", "es-ES", "10\u00a0%"],
    ["10", "es-ES", "10\u00a0%"],
    ["17.50", "es-ES", "17,5\u00a0%"],
    ["17.5", "ca-ES", "17,5\u00a0%"],
    ["21", "gl-ES", "21\u00a0%"],
    ["5.25", "eu-ES", "%\u00a05,25"],
    ["0.00", "es-ES", "0\u00a0%"],
    ["17.50", "en-GB", "17.5%"],
  ])("writes %s in %s as %s", (rate, locale, expected) => {
    expect(formatVatRate(rate, locale)).toBe(expected);
  });
});

describe("formatAmount", () => {
  it.each([
    ["13.64", "es-ES", "13,64"],
    ["1234.56", "es-ES", "1234,56"],
    ["10000.00", "es-ES", "10.000,00"],
    ["-1.21", "eu-ES", "-1,21"],
    ["10000.00", "fr-FR", "10 000,00"],
  ])("writes %s in %s as %s", (value, locale, expected) => {
    expect(formatAmount(value, locale)).toBe(expected);
  });
});

it.each(["gl", "gl-ES"])("keeps Galician digit groups together on paper in %s", (locale) => {
  expect(formatMoney("-1310", locale)).toBe("-1\u00a0310,00 €");
  expect(formatAmount("-1310", locale)).toBe("-1\u00a0310,00");
  expect(formatMoney("-1310", locale, "a4")).toBe("−1\u00a0310,00 €");
  expect(formatAmount("-1310", locale, "a4")).toBe("−1\u00a0310,00");
});
