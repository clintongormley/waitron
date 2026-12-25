import { expect, it } from "vitest";
import type { TillProduct } from "../api/menu-api.js";
import { storedAmount, typedAmount, typedUnitName } from "./typed-amount.js";

const dish: TillProduct = {
  id: "ham",
  name: "Ham",
  unitPrice: "10.00",
  category: null,
  allergens: null,
};
const ham: TillProduct = { ...dish, pricingUnit: "weight" };
const own = (precision: number): TillProduct => ({
  ...dish,
  unit: {
    id: "tray",
    staffName: "Tray",
    staffAbbreviation: "tr",
    name: { en: "Tray" },
    abbreviation: { en: "tr" },
    precision,
    hardwareUnit: null,
    measure: true,
  },
});

it("types a dish priced per kilogram in grams, and stores kilograms", () => {
  expect(typedUnitName(ham)).toBe("g");
  expect(storedAmount("1250", ham)).toBe("1.25");
  expect(typedAmount("1.250", ham)).toBe("1250");
  expect(storedAmount("12.5", ham)).toBeNull();
  expect(storedAmount("1250.0", ham)).toBeNull();
});

it.each<[number, string, string | null]>([
  [3, "1.250", "1.250"],
  [3, "2.", "2"],
  [3, "1.2345", null],
  [3, "0", null],
  [0, "250", "250"],
  [0, "250.0", null],
])("with a venue's own unit of %s decimals, stores %s as %s", (precision, typed, stored) => {
  expect(storedAmount(typed, own(precision))).toBe(stored);
  expect(typedAmount("1.250", own(precision))).toBe("1.250");
  expect(typedUnitName(own(precision))).toBe("tr");
});
