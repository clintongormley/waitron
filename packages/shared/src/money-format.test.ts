import { afterEach, expect, it, vi } from "vitest";
import { currencySymbol, formatMoney, formatWholeEuros } from "./money-format.js";
import { moneySpacing } from "./number-format.js";

afterEach(() => {
  vi.restoreAllMocks();
});

// The Spanish separator before the € is U+00A0 or U+202F depending on the ICU build, so it is
// normalised rather than pinned.
const norm = (s: string): string => s.replace(/[\u00A0\u202F]/g, " ");

it("writes an amount as Spanish euros", () => {
  expect(norm(formatMoney("12.27", "es-ES"))).toBe("12,27 €");
  expect(norm(formatMoney("1500.00", "es-ES"))).toBe("1500,00 €");
  expect(norm(formatMoney("12345.60", "es-ES"))).toBe("12.345,60 €");
});

it("writes an amount as English euros", () => {
  expect(formatMoney("12.27", "en")).toBe("€12.27");
  expect(formatMoney("1500.00", "en")).toBe("€1,500.00");
});

it("always shows two decimal places, rounding a third", () => {
  expect(formatMoney("3", "en")).toBe("€3.00");
  expect(formatMoney("2.5", "en")).toBe("€2.50");
  expect(formatMoney("0.005", "en")).toBe("€0.01");
  expect(formatMoney("0.004", "en")).toBe("€0.00");
  expect(formatMoney("-0.004", "en")).toBe("€0.00");
  expect(formatMoney("-0.005", "en")).toBe("−\u2060€0.01");
});

it("writes zero and negative amounts", () => {
  expect(formatMoney("0.00", "en")).toBe("€0.00");
  expect(formatMoney("-4.50", "en")).toBe("−\u2060€4.50");
  expect(norm(formatMoney("-4.50", "es-ES"))).toBe("−4,50 €");
  expect(norm(formatMoney("-4.50", "eu-ES"))).toBe("−4,50 €");
});

it("builds one formatter per locale and reuses it", () => {
  const Original = Intl.NumberFormat;
  const built: string[] = [];
  vi.spyOn(Intl, "NumberFormat").mockImplementation(function (
    locale?: Intl.LocalesArgument,
    options?: Intl.NumberFormatOptions,
  ) {
    built.push(String(locale));
    return new Original(locale, options);
  } as typeof Intl.NumberFormat);
  formatMoney("1.00", "fr-FR");
  formatMoney("2.00", "fr-FR");
  expect(built).toEqual(["fr-FR"]);
  formatMoney("1.00", "de-DE");
  expect(built).toEqual(["fr-FR", "de-DE"]);
  expect(norm(formatMoney("1.00", "fr-FR"))).toBe("1,00 €");
});

it("puts the euro sign before the amount in English, as the dashboard's English writes it", () => {
  expect(currencySymbol("en")).toEqual({ symbol: "€", side: "before" });
  expect(currencySymbol("en-GB")).toEqual({ symbol: "€", side: "before" });
  expect(currencySymbol("en-GB", true)).toEqual({ symbol: "€", side: "before" });
});

it("puts the euro sign after the amount in Spanish", () => {
  expect(currencySymbol("es-ES")).toEqual({ symbol: "€", side: "after" });
  expect(currencySymbol("es-ES", true)).toEqual({ symbol: "\u00a0€", side: "after" });
});

it("reads the side from where the locale writes the sign, not from its decimal comma", () => {
  // Dutch writes a decimal comma, as Spanish does, but puts the sign first: "€ 9,00".
  expect(currencySymbol("nl-NL")).toEqual({ symbol: "€", side: "before" });
  expect(currencySymbol("nl-NL", true)).toEqual({ symbol: "€\u00a0", side: "before" });
});

it("reads the sign itself from the locale", () => {
  // Swiss German writes euros with the code rather than the sign: "EUR 9.00".
  expect(currencySymbol("de-CH")).toEqual({ symbol: "EUR", side: "before" });
});

it("shares one formatter per locale with formatMoney", () => {
  const Original = Intl.NumberFormat;
  const built: string[] = [];
  vi.spyOn(Intl, "NumberFormat").mockImplementation(function (
    locale?: Intl.LocalesArgument,
    options?: Intl.NumberFormatOptions,
  ) {
    built.push(String(locale));
    return new Original(locale, options);
  } as typeof Intl.NumberFormat);
  currencySymbol("it-IT");
  formatMoney("1.00", "it-IT");
  currencySymbol("it-IT");
  expect(built).toEqual(["it-IT"]);
});

it("writes whole euros with no cents, and keeps cents where formatMoney asks for them", () => {
  expect(formatWholeEuros("85.00", "en")).toBe("€85");
  expect(formatWholeEuros("1500", "en")).toBe("€1,500");
  expect(formatWholeEuros("-85.00", "en")).toBe("−\u2060€85");
  expect(norm(formatWholeEuros("100.00", "es-ES"))).toBe("100 €");
  expect(formatMoney("85.00", "en")).toBe("€85.00");
});

it("builds one whole-euro formatter per locale and reuses it", () => {
  const Original = Intl.NumberFormat;
  const built: string[] = [];
  vi.spyOn(Intl, "NumberFormat").mockImplementation(function (
    locale?: Intl.LocalesArgument,
    options?: Intl.NumberFormatOptions,
  ) {
    built.push(`${String(locale)} ${options?.maximumFractionDigits ?? "-"}`);
    return new Original(locale, options);
  } as typeof Intl.NumberFormat);
  formatWholeEuros("1.00", "it-IT");
  formatWholeEuros("2.00", "it-IT");
  expect(built).toEqual(["it-IT 0"]);
  formatWholeEuros("1.00", "pt-PT");
  expect(built).toEqual(["it-IT 0", "pt-PT 0"]);
});

it.each(["gl", "gl-ES"])("groups Galician euros from four digits in %s", (locale) => {
  expect(formatMoney("999.99", locale)).toBe("999,99\u00a0€");
  expect(formatMoney("1000", locale)).toBe("1\u00a0000,00\u00a0€");
  expect(formatMoney("-1234567.89", locale)).toBe("−1\u00a0234\u00a0567,89\u00a0€");
  expect(formatWholeEuros("1000", locale)).toBe("1\u00a0000\u00a0€");
});

it.each([
  ["1\u00a0234,50\u00a0€", "gl-ES", "1\u00a0234,50 €"],
  ["12,50\u202f€", "gl-ES", "12,50 €"],
  ["1\u202f234,50\u202f€", "fr-FR", "1 234,50 €"],
  ["12,50\u00a0€", "es-ES", "12,50 €"],
])("writes the spaces of %j in %s as %j", (value, locale, spaced) => {
  expect(moneySpacing(value, locale)).toBe(spaced);
});
