import { describe, expect, it } from "vitest";
import { normaliseInvoiceTaxId } from "./invoice-tax-number.js";

const SPELLINGS: [string, string][] = [
  ["es 12345678z", "12345678Z"],
  ["ES12345678Z", "12345678Z"],
  ["12345678 Z", "12345678Z"],
  ["12.345.678-Z", "12345678Z"],
  ["\t12345678z\u00a0", "12345678Z"],
  ["12345678\u00a0Z", "12345678Z"],
  ["Es12345678z", "12345678Z"],
  ["12345678\u2011Z", "12345678Z"],
  ["12345678\u2013Z", "12345678Z"],
  ["12345678z\u200b", "12345678Z"],
  ["E12345674", "E12345674"],
  ["ESE12345674", "E12345674"],
  ["es e1234567-4", "E12345674"],
  ["X1234567L", "X1234567L"],
  ["esx1234567l", "X1234567L"],
  ["B76543214", "B76543214"],
  ["1234567L", "01234567L"],
  ["01234567L", "01234567L"],
  ["es 1234567l", "01234567L"],
  ["12345678Z" + " ".repeat(55), "12345678Z"],
];

describe("normaliseInvoiceTaxId", () => {
  it.each([
    ...SPELLINGS,
    ["ESES12345678Z", "ES12345678Z"],
    ["12345678", "12345678"],
    ["A".repeat(20), "A".repeat(20)],
  ])("compares stored %j as %j", (stored, expected) => {
    expect(normaliseInvoiceTaxId(stored)).toBe(expected);
  });
});
