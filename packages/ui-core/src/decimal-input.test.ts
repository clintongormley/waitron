import { expect, test, vi } from "vitest";
import { parseDecimalInput, formatDecimalInput, decimalMark } from "./decimal-input.js";

test.each(["2.80", "2,80", " 2,80 "])("parses %s without losing precision", (value) => {
  expect(parseDecimalInput(value)).toBe("2.80");
});
test.each(["", "1.2.3", "1,234.56", "1.234,56", "1 234", "1e3", "Infinity", "0.", "0,"])(
  "refuses %s without guessing grouping",
  (value) => {
    expect(parseDecimalInput(value)).toBeNull();
  },
);
test("decimal display preserves digits and trailing zeros, without grouping", () => {
  expect(formatDecimalInput("123456789012.123456789", "es")).toBe("123456789012,123456789");
  expect(formatDecimalInput("2,80", "en")).toBe("2.80");
  expect(formatDecimalInput("2.80", "es")).toBe("2,80");
  expect(formatDecimalInput("2.80", "en")).toBe("2.80");
  expect(formatDecimalInput("2", "es")).toBe("2");
  expect(formatDecimalInput("0.", "es")).toBe("0,");
  expect(formatDecimalInput("-0.125", "es")).toBe("-0,125");
  expect(formatDecimalInput("1,234.56", "es")).toBe("1,234.56");
  expect(formatDecimalInput("", "es")).toBe("");
  expect(decimalMark("en")).toBe(".");
  expect(decimalMark("es")).toBe(",");
});

test("decimal display uses a full stop if formatting supplies no decimal separator", () => {
  const parts = vi
    .spyOn(Intl.NumberFormat.prototype, "formatToParts")
    .mockReturnValue([{ type: "integer", value: "1" }]);
  try {
    expect(formatDecimalInput("1,250", "fr-FR")).toBe("1.250");
  } finally {
    parts.mockRestore();
  }
});

test("Galician inputs keep the comma and every digit in Chromium", () => {
  expect(decimalMark("gl-ES")).toBe(",");
  expect(formatDecimalInput("123456789012.1234567890", "gl")).toBe("123456789012,1234567890");
});

test("Basque input keeps a decimal comma without rounding", () => {
  expect(formatDecimalInput("1234.5600", "eu-ES")).toBe("1234,5600");
});
