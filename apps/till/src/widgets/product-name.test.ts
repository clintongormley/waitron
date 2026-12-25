import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { setLocale } from "../i18n/t.js";
import {
  addSheetPrice,
  customerProductName,
  lineProductName,
  productName,
  productTilePrice,
  productUnit,
  rowUnitPrice,
  soldByTheUnit,
  unitName,
} from "./product-name.js";
import type { TillProduct } from "../api/menu-api.js";
import { setContentLanguages } from "@waitron/ui";

/**
 * The staff name and the customer name are DELIBERATELY different text in every fixture here. With
 * the same text on both a test cannot tell which one the till rendered, and the assertion would hold
 * whichever the code picked.
 */
function product(over: Partial<TillProduct> = {}): TillProduct {
  return {
    id: "p1",
    name: "Coffee",
    customerName: { es: "Freshly brewed coffee (es)", en: "Freshly ground coffee" },
    pricingUnit: "each",
    unitPrice: "1.00",
    category: null,
    allergens: null,
    ...over,
  };
}

beforeEach(() => setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] }));

afterEach(() => {
  setLocale("es-ES");
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
});

describe("productName", () => {
  it("renders the staff name, not the customer translation for the current locale", () => {
    setLocale("es-ES");
    expect(productName(product())).toBe("Coffee");
  });

  it("renders the staff name under every content-language setting", () => {
    setLocale("fr-FR");
    setContentLanguages({ defaultLanguage: "es", languages: ["es", "fr", "en"] });
    expect(productName(product())).toBe("Coffee");
    setLocale("en-GB");
    setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
    expect(productName(product())).toBe("Coffee");
  });

  it("renders the staff name for a product with no customer name at all", () => {
    expect(productName(product({ customerName: null }))).toBe("Coffee");
  });

  it("names the product alone — a chosen variant names only a line", () => {
    expect(productName(product({ variantId: "v1", variantName: "Large" }))).toBe("Coffee");
  });
});

describe("customerProductName", () => {
  it("reads an EXPLICIT locale over the current one — the printed sheet renders in the invoice locale", () => {
    setLocale("es-ES");
    setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
    expect(customerProductName(product(), "en")).toBe("Freshly ground coffee");
    expect(customerProductName(product(), "es")).toBe("Freshly brewed coffee (es)");
  });

  it("does not substitute another content language for the printed sheet's language", () => {
    setContentLanguages({ defaultLanguage: "ca", languages: ["ca", "en"] });
    expect(customerProductName(product({ customerName: { ca: "Coffee (ca)" } }), "en-GB")).toBe(
      "Coffee",
    );
    expect(
      customerProductName(
        product({ customerName: { en: "English coffee", ca: "Coffee (ca)" } }),
        "es-ES",
      ),
    ).toBe("Coffee");
  });

  it("does not print stored customer text in a disabled language", () => {
    setContentLanguages({ defaultLanguage: "ca", languages: ["ca", "en"] });
    expect(
      customerProductName(
        product({
          customerName: { es: "Customer coffee (es)", en: "English coffee", ca: "Coffee (ca)" },
        }),
        "es-ES",
      ),
    ).toBe("Coffee");
  });

  it("uses the customer text when the requested enabled translation exists", () => {
    expect(customerProductName(product(), "es")).not.toBe("Coffee");
  });

  it("falls back to the staff name when the product has no customer text at all", () => {
    expect(customerProductName(product({ customerName: null }), "en")).toBe("Coffee");
  });

  it("falls back to the staff name when the customer map is blank", () => {
    expect(customerProductName(product({ customerName: { es: "  " } }), "es")).toBe("Coffee");
  });
});

describe("lineProductName", () => {
  it("names the line by the product and variant STAFF names", () => {
    setLocale("es-ES");
    const line = product({
      variantId: "v1",
      variantName: "Large",
      variantCustomerName: { es: "Large mug (es)", en: "Large cup" },
    });
    expect(lineProductName(line)).toBe("Coffee (Large)");
  });

  it("names the product alone when no variant was chosen", () => {
    expect(lineProductName(product())).toBe("Coffee");
  });

  it("names the line by the variant's staff name even when the variant has no customer name", () => {
    expect(lineProductName(product({ variantId: "v1", variantName: "Small" }))).toBe(
      "Coffee (Small)",
    );
  });
});

describe("unitName", () => {
  beforeEach(() => {
    setLocale("en-GB");
    setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  });

  it("labels a product with its unit's abbreviation, not the full name", () => {
    const p: TillProduct = {
      ...product(),
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "u",
        name: { en: "Kilogram" },
        abbreviation: { en: "kg" },
        precision: 3,
        hardwareUnit: "kg",
      },
    };
    expect(unitName(p)).toBe("kg");
  });

  it("falls back to a synthesised weight abbreviation when the product carries no unit", () => {
    const p = { ...product(), pricingUnit: "weight" as const };
    expect(unitName(p)).toBe("kg");
  });

  it("uses the Spanish staff abbreviation with Catalan-only menu content", () => {
    setLocale("es-ES");
    setContentLanguages({ defaultLanguage: "ca", languages: ["ca"] });
    expect(unitName(product())).toBe("ud");
  });

  it("falls back to the each abbreviation for a non-weight product with no unit", () => {
    // product() defaults pricingUnit to "each".
    expect(unitName(product())).toBe("ea");
  });
});

describe("soldByTheUnit", () => {
  const unit = (precision: number, hardwareUnit: "kg" | null) => ({
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "u1",
    name: { en: "unit" },
    abbreviation: { en: "u" },
    precision,
    hardwareUnit,
  });

  it("is true only for a whole-number unit with no code that is not a measure", () => {
    expect(soldByTheUnit(product())).toBe(true);
    expect(soldByTheUnit(product({ pricingUnit: "weight" }))).toBe(false);
    expect(soldByTheUnit(product({ unit: unit(0, null) }))).toBe(true);
    expect(soldByTheUnit(product({ unit: { ...unit(0, null), measure: true } }))).toBe(false);
    expect(soldByTheUnit(product({ unit: unit(2, null) }))).toBe(false);
    expect(soldByTheUnit(product({ unit: unit(0, "kg") }))).toBe(false);
  });
});

describe("unit labels without ids", () => {
  it("labels the legacy each product in Spanish when Spanish is the only content language", () => {
    setLocale("es-ES");
    setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
    expect(unitName(product())).toBe("ud");
  });

  it("labels the legacy weighed product in Spanish when Spanish is the only content language", () => {
    setLocale("es-ES");
    setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
    expect(unitName(product({ pricingUnit: "weight" }))).toBe("kg");
  });

  it("uses its staff abbreviation when translated abbreviations have no enabled text", () => {
    setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
    expect(
      unitName(
        product({
          unit: {
            staffName: "Staff unit",
            staffAbbreviation: "su",
            id: "d6a9d42f-9252-4a83-b722-0fd7f951e9a0",
            name: { es: "Box (es)" },
            abbreviation: { en: "box" },
            precision: 0,
            hardwareUnit: null,
          },
        }),
        "es-ES",
      ),
    ).toBe("su");
  });

  it("uses the content default abbreviation when the requested translation is missing", () => {
    setContentLanguages({ defaultLanguage: "en", languages: ["es", "en"] });
    expect(
      unitName(
        product({
          unit: {
            staffName: "Staff unit",
            staffAbbreviation: "su",
            id: "d6a9d42f-9252-4a83-b722-0fd7f951e9a0",
            name: { en: "Box" },
            abbreviation: { en: "box" },
            precision: 0,
            hardwareUnit: null,
          },
        }),
        "es-ES",
      ),
    ).toBe("box");
  });

  it("uses its staff abbreviation when neither map holds enabled text", () => {
    setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
    expect(
      unitName(
        product({
          unit: {
            staffName: "Staff unit",
            staffAbbreviation: "su",
            id: "d6a9d42f-9252-4a83-b722-0fd7f951e9a0",
            name: { en: "Box" },
            abbreviation: { en: "box" },
            precision: 0,
            hardwareUnit: null,
          },
        }),
        "es-ES",
      ),
    ).toBe("su");
  });
});

describe("Valencian allergen sheet names", () => {
  it("uses enabled Valencian while keeping Catalan disabled", () => {
    setContentLanguages({ defaultLanguage: "es", languages: ["es", "ca-ES-valencia"] });
    const dish = product({
      customerName: {
        ca: "Catalan coffee",
        "ca-ES-valencia": "Valencian coffee",
        es: "Spanish coffee",
      },
    });
    expect(customerProductName(dish, "ca-ES-valencia")).toBe("Valencian coffee");
    expect(customerProductName(dish, "ca")).toBe("Coffee");
    expect(customerProductName(dish, "invalid_locale")).toBe("Coffee");
  });
});

it("uses each field's staff fallback without changing scale decisions when unit text is renamed", () => {
  const counted = {
    id: "counted",
    staffName: "Staff counted",
    staffAbbreviation: "staff-ea",
    name: { fr: "Disabled count" },
    abbreviation: { fr: "kg" },
    precision: 0,
    hardwareUnit: null,
  };
  const weighed = {
    ...counted,
    id: "mass",
    staffName: "Renamed weight",
    staffAbbreviation: "each",
    precision: 3,
    hardwareUnit: "kg" as const,
  };
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
  expect(unitName(product({ unit: counted }), "es")).toBe("staff-ea");
  expect(soldByTheUnit(product({ unit: counted }))).toBe(true);
  expect(unitName(product({ unit: weighed }), "es")).toBe("each");
  expect(soldByTheUnit(product({ unit: weighed }))).toBe(false);
  const renamedCounted = {
    ...counted,
    staffAbbreviation: "kg",
    abbreviation: { en: "kg", es: "kg" },
  };
  expect(unitName(product({ unit: renamedCounted }), "es")).toBe("kg");
  expect(soldByTheUnit(product({ unit: renamedCounted }))).toBe(true);
  const renamedWeighed = {
    ...weighed,
    staffAbbreviation: "ea",
    abbreviation: { en: "ea", es: "ea" },
  };
  expect(unitName(product({ unit: renamedWeighed }), "es")).toBe("ea");
  expect(soldByTheUnit(product({ unit: renamedWeighed }))).toBe(false);
});

describe("prices beside their units", () => {
  const each = product();
  const kilo = product({ pricingUnit: "weight" });
  const gram = product({
    unit: {
      ...productUnit(kilo),
      id: "gram",
      staffAbbreviation: "g",
      abbreviation: { en: "g", es: "g" },
      hardwareUnit: "g",
      precision: 0,
    },
  });
  const size = (id: string, sold: TillProduct, unitPrice: string) => ({
    pricingUnit: sold.pricingUnit,
    unit: sold.unit,
    category: null,
    allergens: null,
    id,
    name: id,
    unitPrice,
    available: true,
  });
  const dish = (own: TillProduct, ...variants: ReturnType<typeof size>[]) => ({ ...own, variants });

  it.each([
    ["en-GB", "€48.00/kg", "€0.05/g", "€12.00"],
    ["es-ES", "48,00\u00a0€/kg", "0,05\u00a0€/g", "12,00\u00a0€"],
  ])("prices a size by the kilo, the gram and the piece in %s", (locale, byKilo, byGram, piece) => {
    setLocale(locale);
    expect(rowUnitPrice(size("whole", kilo, "48.00"))).toBe(byKilo);
    expect(rowUnitPrice(size("cut", gram, "0.05"))).toBe(byGram);
    expect(rowUnitPrice(size("plate", each, "12.00"))).toBe(piece);
  });

  it.each([
    ["en-GB", "€40.00–€48.00/kg", "€12.00–€15.00", "€12.00–€48.00"],
    [
      "es-ES",
      "40,00\u00a0€–48,00\u00a0€/kg",
      "12,00\u00a0€–15,00\u00a0€",
      "12,00\u00a0€–48,00\u00a0€",
    ],
  ])(
    "names a range's unit only when every size is sold in it in %s",
    (locale, kilos, pieces, mixed) => {
      setLocale(locale);
      const plate = size("plate", each, "12.00");
      const whole = size("whole", kilo, "48.00");
      const half = size("half", kilo, "40.00");
      expect(productTilePrice(dish(kilo, half, whole))).toBe(kilos);
      expect(productTilePrice(dish(each, half, whole))).toBe(kilos);
      expect(productTilePrice(dish(kilo, plate, size("big", each, "15.00")))).toBe(pieces);
      expect(productTilePrice(dish(kilo, plate, whole))).toBe(mixed);
      expect(productTilePrice(dish(each, whole, plate))).toBe(mixed);
    },
  );

  it("drops the unit between two counted units with different names, and not between two units with one name", () => {
    setLocale("en-GB");
    const piece = {
      ...productUnit(each),
      id: "pc",
      staffAbbreviation: "pc",
      abbreviation: { en: "pc" },
    };
    const pieces = size("pieces", product({ unit: piece }), "2.00");
    const others = size("others", product({ unit: { ...piece, id: "pc-2" } }), "3.00");
    expect(productTilePrice(dish(each, pieces, size("plate", each, "12.00")))).toBe("€2.00–€12.00");
    expect(productTilePrice(dish(each, pieces, others))).toBe("€2.00–€3.00/pc");
  });

  it("heads the add sheet with the chosen size's price only when the sizes' units differ", () => {
    setLocale("en-GB");
    const plate = size("plate", each, "12.00");
    const whole = size("whole", kilo, "48.00");
    const mixed = dish(kilo, plate, whole);
    expect(addSheetPrice(mixed, { ...mixed, ...whole })).toBe("€48.00/kg");
    expect(addSheetPrice(mixed, { ...mixed, ...plate })).toBe("€12.00");
    expect(addSheetPrice(mixed, mixed)).toBe("€12.00–€48.00");
    const kilos = dish(kilo, size("half", kilo, "40.00"), whole);
    expect(addSheetPrice(kilos, { ...kilos, ...whole })).toBe("€40.00–€48.00/kg");
    expect(addSheetPrice(kilo, kilo)).toBe("€1.00/kg");
  });
});
