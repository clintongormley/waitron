import { it, expect } from "vitest";
import { daysOffText, daysInRowText } from "./day-warnings.js";
it.each([
  ["two_together", "No 2 days off together.", "Sin 2 días libres seguidos."],
  ["day_and_half", "No 1½ days off together.", "Sin 1½ días libres seguidos."],
  ["two_days", "Fewer than 2 days off.", "Menos de 2 días libres."],
  ["day_and_half_day", "Less than 1½ days off.", "Menos de 1½ días libres."],
] as const)("names the missing rest and its source for %s", (pattern, en, es) => {
  expect(daysOffText(pattern, "Floor", "en")).toBe(en + " Floor.");
  expect(daysOffText(pattern, "Sala", "es")).toBe(es + " Sala.");
});
it("distinguishes actual run length from the limit", () => {
  expect(daysInRowText(8, 6, "Floor, full time", "en")).toBe(
    "8 days in a row. Floor, full time: at most 6.",
  );
  expect(daysInRowText(8, 6, "Sala", "es")).toBe("8 días seguidos. Sala: como máximo 6.");
});

it.each([
  [
    "ca-ES",
    "Sense 2 dies lliures seguits. Sala.",
    "Menys d’1½ dies lliures. Sala.",
    "8 dies seguits. Sala: com a màxim 6.",
  ],
  [
    "gl-ES",
    "Sen 2 días libres seguidos. Sala.",
    "Menos de 1½ días libres. Sala.",
    "8 días seguidos. Sala: como máximo 6.",
  ],
  [
    "eu-ES",
    "Ez ditu 2 egun libre jarraian. Sala.",
    "1½ egun libre baino gutxiago. Sala.",
    "8 egun jarraian. Sala: gehienez 6.",
  ],
])("warns in the reader's own language, %s", (locale, together, fewer, run) => {
  expect(daysOffText("two_together", "Sala", locale)).toBe(together);
  expect(daysOffText("day_and_half_day", "Sala", locale)).toBe(fewer);
  expect(daysInRowText(8, 6, "Sala", locale)).toBe(run);
});
