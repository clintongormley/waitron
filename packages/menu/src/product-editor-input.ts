import {
  AppError,
  basisPointsToDecimal,
  contentLanguageCode,
  decimal,
  isUuid,
  toScale,
  validateAllergens,
  colorOrNull,
  validateDietaryDeclarations,
  nonBlankTranslations,
  isProductOrdering,
  stringToBasisPoints,
  type ProductOrdering,
} from "@waitron/shared";
import { isProductPrice } from "./modifier-limits.js";
import { validateOptionalTranslations } from "./optional-translations.js";
import { isModifierListKind } from "./product-modifiers.js";
import type { ProductEditorSaveBody, ProductModifierRef } from "@waitron/shared";
export type { ProductEditorInput } from "@waitron/shared";
import "./errors.js";

function invalid(field: string): never {
  throw new AppError("product.invalid", { field });
}
function object(value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}
function translations(value: unknown, field: string): Record<string, string> {
  const entries = Object.entries(object(value, field));
  for (const [language, text] of entries) {
    contentLanguageCode(language);
    if (typeof text !== "string") invalid(field);
  }
  return Object.fromEntries(entries) as Record<string, string>;
}
function id(value: unknown, field: string): string {
  if (typeof value !== "string" || !isUuid(value)) invalid(field);
  return value.toLowerCase();
}
/** `null` (the Each option) parses to null; any other value must be a uuid, or it throws. */
function nullableId(value: unknown, field: string): string | null {
  return value === null ? null : id(value, field);
}
/**
 * The product's ordered attachment list: each entry names one list and which KIND of list it is, and
 * the array's order is the order a diner is offered them. Ids are lower-cased by {@link id}, so a
 * duplicate that differs only in case is still a duplicate.
 *
 * A repeated (kind, id) pair is refused rather than collapsed: the list is ordered, so a caller who
 * sent the same list twice meant something this model cannot express. The same id under the two
 * DIFFERENT kinds is two different lists and is allowed.
 *
 * Refusals name the entry (`modifiers.0.kind`), not the whole field. Only a problem with the array
 * ITSELF names the bare field.
 *
 * What this does NOT check is that the ids name real lists — that needs the transaction, and it is
 * `assertRefsExist`'s job at write time.
 */
function modifiers(value: unknown, field: string): ProductModifierRef[] {
  if (!Array.isArray(value)) invalid(field);
  const seen = new Set<string>();
  return value.map((entry, index): ProductModifierRef => {
    const at = `${field}.${index}`;
    const ref = object(entry, at);
    if (!isModifierListKind(ref.kind)) invalid(`${at}.kind`);
    const listId = id(ref.id, `${at}.id`);
    const key = `${ref.kind}\u0000${listId}`;
    if (seen.has(key)) invalid(`${at}.id`);
    seen.add(key);
    return { kind: ref.kind, id: listId };
  });
}
function price(value: unknown, field: string): string {
  if (typeof value !== "string" || !isProductPrice(value)) invalid(field);
  return toScale(decimal(value), 2);
}
function ordering(value: unknown, field: string): ProductOrdering {
  if (!isProductOrdering(value)) invalid(field);
  return value;
}
function boolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") invalid(field);
  return value;
}
function nullableText(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") invalid(field);
  return value.trim() || null;
}
function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") invalid(field);
  return value.trim();
}
/** Optional translated text: null/absent or an all-blank map means "no value" (falls back to name). */
function nullableTranslations(value: unknown, field: string): Record<string, string> | null {
  if (value === null || value === undefined) return null;
  return nonBlankTranslations(validateOptionalTranslations(translations(value, field)));
}

/** `null` is a variant's blank; a product with no parent refuses it as malformed. */
function inheritable<T>(
  value: unknown,
  field: string,
  isVariant: boolean,
  parse: (value: unknown, field: string) => T,
): T | null {
  return isVariant && value === null ? null : parse(value, field);
}
/** Whether the rate is one the area offers is checked in the transaction, which reads the area. */
function rate(value: unknown, field: string): string {
  if (typeof value !== "string") invalid(field);
  return value;
}
/** Any well-formed rate, at two places, so a rate that has left the area's pickable ones still
 * compares; null is a variant following its product. */
function readRate(value: unknown, field: string): string | null {
  if (value === null) return null;
  if (typeof value !== "string") invalid(field);
  try {
    return basisPointsToDecimal(stringToBasisPoints(value));
  } catch {
    invalid(field);
  }
}
/** A variant has no variants or attached lists of its own, so only an empty one is taken. */
function emptyOnVariant<T>(values: T[], field: string, isVariant: boolean): T[] {
  if (isVariant && values.length > 0) invalid(field);
  return values;
}

/**
 * Parse the complete write body before touching storage; reference ownership is checked in the
 * transaction, and so is `parentId` against the stored parent. `isVariant` is the STORED row's.
 */
export function parseProductEditorInput(
  value: unknown,
  { isVariant, update = false }: { isVariant: boolean; update?: boolean },
): ProductEditorSaveBody {
  const body = object(value, "product");
  const parentId =
    body.parentId === undefined ? {} : { parentId: nullableId(body.parentId, "parentId") };
  const name = requiredText(body.name, "name");
  const customerName = nullableTranslations(body.customerName, "customerName");
  // `ordering` replaced it. Refused rather than ignored, so a caller still sending it is not told
  // its setting was saved.
  if (body.soldAlone !== undefined) invalid("soldAlone");
  const orderingValue = ordering(body.ordering, "ordering");
  const description =
    body.description === null ? null : translations(body.description, "description");
  const unitId = nullableId(body.unitId, "unitId");
  // A variant's unit is always its parent's.
  if (isVariant && unitId !== null) invalid("unitId");
  // A body still on the membership contract is refused rather than having its categories ignored.
  if (body.categoryIds !== undefined) invalid("categoryIds");
  if (body.primaryCategoryId !== undefined) invalid("primaryCategoryId");
  // A body still carrying labels is refused rather than having them silently dropped.
  if (body.labelIds !== undefined) invalid("labelIds");
  // The two fields the ordered `modifiers` list replaced. A body carrying either is refused rather
  // than having it ignored: ignoring would save a product with NO attachments and report success,
  // the one outcome a caller still on the old contract could not tell from having worked.
  for (const legacy of ["modifierIds", "optionGroupIds"] as const)
    if (body[legacy] !== undefined) invalid(legacy);
  const attachments = emptyOnVariant(
    modifiers(body.modifiers, "modifiers"),
    "modifiers",
    isVariant,
  );
  const categoryId = nullableId(body.categoryId, "categoryId");
  // A variant's category is always its parent's.
  if (isVariant && categoryId !== null) invalid("categoryId");
  const color = colorOrNull(body.color ?? null, () => invalid("color"));
  // A variant's colour is always its parent's.
  if (isVariant && color !== null) invalid("color");
  // Every line eaten here files at the area's one dine-in rate, and `takeawayVatRate` replaced the
  // takeaway class. Refused rather than ignored, as `soldAlone` is.
  for (const retired of ["vatClass", "takeawayVatClass"] as const)
    if (body[retired] !== undefined) invalid(retired);
  const takeawayRate = inheritable(body.takeawayVatRate, "takeawayVatRate", isVariant, rate);
  const takeawayRateWas =
    update && body.takeawayVatRateWas !== undefined
      ? { takeawayVatRateWas: readRate(body.takeawayVatRateWas, "takeawayVatRateWas") }
      : {};
  if (!Array.isArray(body.variants)) invalid("variants");
  const listed = emptyOnVariant(body.variants, "variants", isVariant);
  const seen = new Set<string>();
  const variants = listed.map((value, index): ProductEditorSaveBody["variants"][number] => {
    const field = `variants.${index}`;
    const variant = object(value, field);
    const variantId = variant.id === undefined ? undefined : id(variant.id, `${field}.id`);
    if (variantId !== undefined) {
      if (seen.has(variantId)) invalid(`${field}.id`);
      seen.add(variantId);
    }
    return {
      ...(variantId === undefined ? {} : { id: variantId }),
      name: requiredText(variant.name, `${field}.name`),
      customerName: nullableTranslations(variant.customerName, `${field}.customerName`),
      kitchenName: nullableText(variant.kitchenName, `${field}.kitchenName`),
      image: nullableText(variant.image, `${field}.image`),
      // Every listed entry is a variant, so a blank price follows the product's.
      unitPrice: inheritable(variant.unitPrice, `${field}.unitPrice`, true, price),
      ...(variant.available === undefined
        ? {}
        : { available: boolean(variant.available, `${field}.available`) }),
      active: boolean(variant.active, `${field}.active`),
    };
  });
  const allergens =
    body.allergens === null
      ? null
      : Object.fromEntries(
          Object.entries(validateAllergens(body.allergens)).map(([code, entry]) => [
            code,
            entry.kinds === undefined ? {} : { kinds: [...entry.kinds] },
          ]),
        );
  return {
    ...parentId,
    name,
    customerName,
    ordering: orderingValue,
    description: nonBlankTranslations(description),
    kitchenName: nullableText(body.kitchenName, "kitchenName"),
    image: nullableText(body.image, "image"),
    unitId,
    unitPrice: inheritable(body.unitPrice, "unitPrice", isVariant, price),
    active: boolean(body.active, "active"),
    ...(body.available === undefined ? {} : { available: boolean(body.available, "available") }),
    takeawayVatRate: takeawayRate,
    ...takeawayRateWas,
    variants,
    categoryId,
    color,
    modifiers: attachments,
    allergens,
    dietaryDeclarations: inheritable(
      body.dietaryDeclarations,
      "dietaryDeclarations",
      isVariant,
      validateDietaryDeclarations,
    ),
  };
}
