import {
  staffPresentationName,
  contentLanguageCode,
  resolveContentText,
  tilePrice,
} from "@waitron/shared";
import { currentContentLanguages } from "@waitron/ui";
import { currentLocale } from "../i18n/t.js";
import { staffUnitPresentation } from "@waitron/menu/src/unit-presentation.js";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import type { TillProduct } from "../api/menu-api.js";

/**
 * The product's STAFF name, plain text. The operator reads the name the venue uses internally, never a
 * customer translation — so unlike every other text on a till screen this one takes no locale.
 */
export function productName(product: TillProduct): string {
  return product.name;
}

/**
 * The staff name of a line, including its product and any selected relative variant.
 */
export function lineProductName(product: TillProduct): string {
  return staffPresentationName({ name: product.name, variantName: product.variantName ?? null });
}

/** For a document a diner reads (the printed allergen sheet), never for an operator lookup. */
export function customerProductName(product: TillProduct, locale: string): string {
  try {
    if (!currentContentLanguages().languages.includes(contentLanguageCode(locale)))
      return product.name;
  } catch {
    return product.name;
  }
  // The sheet uses staff text when its chosen translation is missing; it does not choose another translation.
  return resolveContentText(product.customerName ?? {}, locale, locale) || product.name;
}

export function unitName(
  product: Pick<TillProduct, "unit" | "pricingUnit">,
  locale: string = currentLocale(),
): string {
  const unit = productUnit(product);
  return staffUnitPresentation(unit, locale, currentContentLanguages()).abbreviation;
}

export function productUnit(
  product: Pick<TillProduct, "unit" | "pricingUnit">,
): NonNullable<TillProduct["unit"]> {
  return (
    product.unit ??
    (product.pricingUnit === "weight"
      ? {
          id: "00000000-0000-0000-0000-000000000002",
          staffName: "Kilogram",
          staffAbbreviation: "kg",
          name: { en: "kg", es: "kg" },
          abbreviation: { en: "kg", es: "kg" },
          precision: 3,
          hardwareUnit: "kg" as const,
        }
      : {
          id: EACH_UNIT_ID,
          staffName: "Each",
          staffAbbreviation: "ea",
          name: { en: "each", es: "unidad" },
          abbreviation: { en: "ea", es: "ud" },
          precision: 0,
          hardwareUnit: null,
        })
  );
}

export function productTilePrice(product: TillProduct, locale: string = currentLocale()): string {
  const unit = productUnit(product);
  const suffix = unit.id === EACH_UNIT_ID ? "" : unitName({ unit }, locale);
  return tilePrice(product.unitPrice, product.variants ?? [], suffix, locale);
}

/** An order row's own price: its chosen size's, never the range across the dish's sizes. */
export function rowUnitPrice(product: TillProduct, locale: string = currentLocale()): string {
  return productTilePrice({ ...product, variants: [] }, locale);
}

export function soldByTheUnit(product: Pick<TillProduct, "unit" | "pricingUnit">): boolean {
  const unit = productUnit(product);
  return unit.hardwareUnit === null && unit.precision === 0 && unit.measure !== true;
}
