import { afterEach, beforeEach, expect, it } from "vitest";
import { es } from "../i18n/strings.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { setContentLanguages } from "@waitron/ui";
import { seaBass } from "../../test/set-menu-widgets.js";
import {
  descriptionFor,
  dishLine,
  dishLineParts,
  dishQuantityText,
  draftDishText,
  extraLine,
  kitchenExtraLabel,
  quantityText,
  reopenUnservedText,
  unservedDishText,
  sentDishText,
  sentExtraText,
  sentQuantityText,
  sentUnitText,
  servedOfText,
  storedExtraLabel,
  snapshotDescriptionFor,
  trimQuantity,
} from "./dish-format.js";

let previousLocale: string;
beforeEach(() => {
  previousLocale = currentLocale();
  setLocale("en-GB");
});
afterEach(() => setLocale(previousLocale));

beforeEach(() => setContentLanguages({ defaultLanguage: "es", languages: ["es"] }));

it("trims a three-place quantity's trailing zeros and leaves a whole number alone", () => {
  expect(trimQuantity("2.000")).toBe("2");
  expect(trimQuantity("0.320")).toBe("0.32");
  expect(trimQuantity("10")).toBe("10");
});

it("trims a negative quantity, drops a bare point, and leaves a whole zero alone", () => {
  expect(trimQuantity("-0.50")).toBe("-0.5");
  expect(trimQuantity("2.")).toBe("2");
  expect(trimQuantity("0")).toBe("0");
});

it("names two unserved dishes in the plural even when they share one row", () => {
  expect(reopenUnservedText([{ dishName: "Beer", quantity: "2.000" }])).toBe(
    "This bill cannot be reopened because these dishes are not marked served: Beer\u00a0×\u00a02.",
  );
});

it("names an unserved weighed dish with its amount in grams", () => {
  const ham = {
    dishName: "Ham",
    quantity: "0.200",
    unitName: { en: "kg" },
    hardwareUnit: "kg" as const,
  };
  expect(unservedDishText(ham)).toBe("Ham\u00a0200\u00a0g");
  expect(reopenUnservedText([ham])).toBe(
    t("split.payment_unserved_one").replace("{dishes}", "Ham\u00a0200\u00a0g"),
  );
  expect(reopenUnservedText([ham, ham])).toBe(
    t("split.payment_unserved").replace("{dishes}", "Ham\u00a0200\u00a0g and Ham\u00a0200\u00a0g"),
  );
});

it("keeps a stored receipt name in a language the venue has since disabled", () => {
  // Live menu text reads enabled languages only; a snapshot keeps whatever it was frozen in.
  const frozen = { ca: "Bread with tomato (ca)" };
  expect(descriptionFor(frozen, "staff name", "es")).toBe("staff name");
  expect(snapshotDescriptionFor(frozen, "staff name", "es")).toBe("Bread with tomato (ca)");
});

it("falls back to the given name when a stored receipt name has no text in any language", () => {
  expect(snapshotDescriptionFor({}, "staff name", "es")).toBe("staff name");
  expect(snapshotDescriptionFor({ es: "   ", en: "" }, "staff name", "es")).toBe("staff name");
});

it("splits a counted or measured kitchen label without changing its words", () => {
  setLocale("es-ES");
  expect(
    dishLineParts({ quantity: "2.000", unitName: { es: "pc" }, soldInEach: true }, "Croquette"),
  ).toEqual({ quantity: "2 ×", name: "Croquette", unit: false, ownUnit: false });
  expect(dishLineParts({ quantity: "0.500", unitName: { es: "kg" } }, "Octopus")).toEqual({
    quantity: "0,5 kg",
    name: "Octopus",
    unit: true,
    ownUnit: false,
  });
});

it("leaves the unit out of a dish line counted in Each", () => {
  expect(
    dishLine({ quantity: "2.000", unitName: { es: "pc" }, soldInEach: true }, "Croquette"),
  ).toBe("2 × Croquette");
});

it("shows no unit on a dish line with no unit snapshot", () => {
  expect(dishLine({ quantity: "2.000", unitName: null }, "Croquette")).toBe("2 × Croquette");
});

it.each<Record<string, string>>([{}, { es: "" }, { en: " ", es: "" }])(
  "counts a dish whose unit has no word, %j, as one with no unit",
  (unitName) => {
    expect(dishLine({ quantity: "1.000", unitName }, "Salad")).toBe("1 × Salad");
  },
);

it("keeps a unit worded only in a language the screen did not ask for", () => {
  expect(dishLine({ quantity: "0.500", unitName: { en: "", ca: "kg" } }, "Fish")).toBe(
    "0.5 kg Fish",
  );
});

it("keeps the unit when the payload carries no Each flag", () => {
  expect(dishLine({ quantity: "2.000", unitName: { es: "pc" } }, "Croquette")).toBe(
    "2 pc Croquette",
  );
});

it("keeps a measured unit after the trimmed quantity", () => {
  expect(
    dishLine({ quantity: "0.500", unitName: { es: "kg" }, soldInEach: false }, "Octopus"),
  ).toBe("0.5 kg Octopus");
});

it.each([
  ["en-GB", ["0", "2", "0.5", "0.125", "-0.5", "1234.5"]],
  ["es-ES", ["0", "2", "0,5", "0,125", "-0,5", "1234,5"]],
] as const)("localises displayed dish quantities in %s without grouping", (locale, expected) => {
  setLocale(locale);
  expect(
    ["0.000", "2.000", "0.500", "0.125", "-0.500", "1234.500"].map((quantity) =>
      dishLine({ quantity, unitName: { en: "kg" } }, "Fish"),
    ),
  ).toEqual(expected.map((quantity) => `${quantity} kg Fish`));
  expect(trimQuantity("0.500")).toBe("0.5");
});

it.each([
  { count: "2.000", want: "Olives" },
  { count: "4.000", want: "Olives\u00a0×\u00a02" },
])("shows the count per dish for $count saved extras", ({ count, want }) => {
  expect(storedExtraLabel({ name: "Olives", quantity: count }, "2.000")).toBe(want);
});

it("treats a saved extra with a null unit as a count", () => {
  expect(storedExtraLabel({ name: "Olives", quantity: "1", unitName: null }, "3")).toBe("Olives");
});

it("uses the locale's decimal mark for the saved measure per dish", () => {
  setLocale("es-ES");
  expect(
    storedExtraLabel({ name: "Water", quantity: "0.500", unitName: { es: "kg" } }, "2.000"),
  ).toBe("Water\u00a00,25\u00a0kg");
});

const servedOf = (served: string, quantity: string) =>
  es["table.row_served_of"].replace("{served}", served).replace("{quantity}", quantity);
it.each([
  ["en", "100 ml of 250 ml served", "1 of 3 served"],
  ["es", servedOf("100 ml", "250 ml"), servedOf("1", "3")],
] as const)(
  "counts a part-served measured dish with its unit, a counted dish's bare (%s)",
  (locale, juice, croquettes) => {
    setLocale(locale);
    const count = (served: string, quantity: string) => ({ served, quantity });
    const measured = { countsWholePortions: false, unitName: { en: "ml", es: "ml" } };
    expect(servedOfText(count("100", "250"), measured)).toBe(juice);
    expect(servedOfText(count("1", "3"), { countsWholePortions: true })).toBe(croquettes);
  },
);

it.each([
  { unit: "Waitron's kilograms", hardwareUnit: "kg" as const, amount: "500 g" },
  { unit: "a venue's own unit named kg", hardwareUnit: undefined, amount: "0.5 kg" },
  { unit: "a venue's own unit, answered null", hardwareUnit: null, amount: "0.5 kg" },
])("reads half of $unit as $amount everywhere", ({ hardwareUnit, amount }) => {
  const unitName = { en: "kg" };
  const measured = {
    name: "Ham",
    unitName,
    countsWholePortions: false,
    ...(hardwareUnit == null ? {} : { hardwareUnit }),
  };
  const extra = { ...measured, amount: "0.500" };
  const unit = {
    id: "kg",
    staffName: "Kilogram",
    staffAbbreviation: "kg",
    name: unitName,
    abbreviation: unitName,
    precision: 3,
    hardwareUnit: hardwareUnit ?? null,
  };
  const words = `Ham\u00a0${amount.replace(" ", "\u00a0")}`;
  expect(quantityText("0.500", { unitName, hardwareUnit })).toBe(amount);
  expect(dishQuantityText("Ham", "0.500", { unitName, hardwareUnit })).toBe(words);
  expect(draftDishText("Ham", { quantity: "0.500", product: { ...seaBass.product, unit } })).toBe(
    words,
  );
  expect(sentQuantityText(measured, "0.500")).toBe(amount);
  expect(sentDishText(measured, "0.500")).toBe(words);
  expect(servedOfText({ served: "0.500", quantity: "1.250" }, measured)).toBe(
    `${amount} of 1.25 kg served`,
  );
  expect(dishLineParts({ quantity: "0.500", ...measured }, "Ham")).toEqual({
    quantity: amount,
    name: "Ham",
    unit: true,
    ownUnit: hardwareUnit != null,
  });
  expect(dishLine({ quantity: "0.500", ...measured }, "Ham")).toBe(`${amount} Ham`);
  expect(kitchenExtraLabel(extra)).toBe(`${amount} Ham`);
  expect(sentExtraText(extra)).toBe(words);
  expect(extraLine({ ...extra, amountPerDish: "0.500", soldInEach: false, perDish: 1 })).toBe(
    `${amount} Ham`,
  );
  expect(storedExtraLabel({ ...measured, quantity: "1.000" }, "2.000")).toBe(words);
  expect(sentUnitText(measured)).toBe("kg");
});

it("leaves the code out for a dish counted in Each or in whole portions", () => {
  const dish = { unitName: { en: "kg" }, hardwareUnit: "kg" as const };
  expect(dishLine({ ...dish, quantity: "2.000", soldInEach: true }, "Ham")).toBe("2 × Ham");
  expect(sentQuantityText({ ...dish, countsWholePortions: true }, "2.000")).toBe("2");
});
