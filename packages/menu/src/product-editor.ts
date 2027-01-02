import { eq } from "drizzle-orm";
import { now, products, readSettings, VENUE_SETTINGS, type Transaction } from "@waitron/db";
import { AppError, rateOn, validateDietaryDeclarations } from "@waitron/shared";
import { checkedCells, settleReviewedNames } from "./content-translations.js";
import { advanceCorrectionSources } from "./content-suggestion-store.js";
import { advanceCorrectedSources } from "./content-translation-sources.js";
import { readCategory } from "./categories.js";
import { contentLanguagesOr, savedContentLanguagesIn } from "./content-languages.js";
import { mergeOptionalTranslations } from "./optional-translations.js";
import {
  createProductSkippingNameCheck,
  updateProduct,
  updateProductSkippingNameCheck,
} from "./operations.js";
import { readProductModifiers, writeProductModifiers } from "./product-modifiers.js";
import { mediaImageExists } from "./sections.js";
import { priceOrNull } from "./offer-price.js";
import { deleteProducts } from "./delete.js";
import { assertFamilyNamesFree, readUpdatedName, type StoredName } from "./product-names.js";
import { listProductVariants, writeProductVariantsSkippingNameCheck } from "./variants.js";
import { productWithId } from "./variant-fallback.js";
import { parseProductEditorInput } from "./product-editor-input.js";
import {
  checkPickableTakeawayVatRate,
  followParentTakeawayVatRateFromRows,
  readOwnTakeawayVatSchedules,
  readTakeawayVatRows,
  readVenueVatRates,
  setTakeawayVatRateFromRows,
  takeawayVatChangesAfter,
  takeawayVatRatesToday,
  venueDateAt,
} from "./takeaway-vat-rates.js";
export { parseProductEditorInput, type ProductEditorInput } from "./product-editor-input.js";
import type { InheritedValues, ProductEditorValue, ProductTakeawayVatRates } from "@waitron/shared";
export type { InheritedValues, ProductEditorValue } from "@waitron/shared";
import "./errors.js";

/** The row as stored: a variant's blanks read blank here, never as its parent's. */
const columns = {
  id: products.id,
  parentId: products.parentId,
  name: products.name,
  customerName: products.customerName,
  ordering: products.ordering,
  description: products.description,
  kitchenName: products.kitchenName,
  image: products.image,
  unitPrice: products.unitPrice,
  active: products.active,
  available: products.available,
  allergens: products.allergens,
  dietaryDeclarations: products.dietaryDeclarations,
  courseId: products.courseId,
  unitId: products.unitId,
  categoryId: products.categoryId,
  color: products.color,
};

/** A hidden custom-item product reads as no product, as it does in the product list. */
async function readStored(tx: Transaction, productId: string) {
  const [row] = await tx.select(columns).from(products).where(productWithId(productId, "any"));
  if (!row) throw new AppError("product.not_found", { productId });
  const stored = row;
  return {
    stored: {
      ...stored,
      unitPrice: priceOrNull(stored.unitPrice),
      dietaryDeclarations:
        stored.dietaryDeclarations === null
          ? null
          : validateDietaryDeclarations(stored.dietaryDeclarations),
    },
  };
}

/** A parent has no parent of its own, so `products_top_level_owns_ck` sets its price and dietary
 * declarations. */
async function readInherited(
  tx: Transaction,
  parentId: string,
  takeawayVatRate: string,
): Promise<InheritedValues> {
  const { stored: parent } = await readStored(tx, parentId);
  return {
    name: parent.name,
    description: parent.description,
    image: parent.image,
    unitPrice: parent.unitPrice!,
    takeawayVatRate,
    unitId: parent.unitId,
    categoryId: parent.categoryId,
    courseId: parent.courseId,
    allergens: parent.allergens,
    dietaryDeclarations: parent.dietaryDeclarations!,
  };
}

/** Today's takeaway rate of the product's own rows, and of its parent's when it has one (a variant
 * without rows of its own is absent), and the product's own changes scheduled after today. */
async function takeawayRatesOf(
  tx: Transaction,
  productId: string,
  parentId: string | null,
  today: () => Promise<string>,
): Promise<{ rates: Map<string, string>; fields: ProductTakeawayVatRates }> {
  const topLevel = parentId ?? productId;
  const own = await readOwnTakeawayVatSchedules(tx, [...new Set([productId, topLevel])]);
  const ownRows = own.get(productId) ?? [];
  // An empty list makes `takeawayVatRatesToday` refuse a product with no parent and no rows.
  if (!own.has(topLevel)) own.set(topLevel, []);
  let day: Promise<string> | undefined;
  const onceToday = () => (day ??= today());
  const rates = await takeawayVatRatesToday(own, onceToday);
  const takeawayVatRate = rates.get(productId) ?? null;
  return {
    rates,
    fields: {
      takeawayVatRate,
      takeawayVatRateWas: takeawayVatRate,
      takeawayVatChanges: ownRows.some((row) => row.from !== null)
        ? takeawayVatChangesAfter(ownRows, await onceToday())
        : [],
    },
  };
}

/** The three takeaway fields {@link readProductEditor} answers for the product, on `today`, the
 * venue's day. */
export async function readTakeawayVatRatesOf(
  tx: Transaction,
  productId: string,
  today: string,
): Promise<ProductTakeawayVatRates> {
  const [row] = await tx
    .select({ id: products.id, parentId: products.parentId })
    .from(products)
    .where(productWithId(productId, "any"));
  if (!row) throw new AppError("product.not_found", { productId });
  return (await takeawayRatesOf(tx, row.id, row.parentId, () => Promise.resolve(today))).fields;
}

function noInstant(): Promise<string> {
  throw new Error("readProductEditor was given no instant, and this product has a dated rate");
}

/** A product's editor value, or a variant's: its own stored values, and its parent's beside them.
 * A variant has no category, unit or colour of its own, so one it still stores is never read back.
 * `at` is the instant whose venue day gives today's takeaway rate: the same clock a save compares
 * against, so a draft built from this read is judged on the day it was read. */
export async function readProductEditor(
  tx: Transaction,
  productId: string,
  at?: Date,
): Promise<ProductEditorValue> {
  const { stored: row } = await readStored(tx, productId);
  const { rates, fields } = await takeawayRatesOf(tx, row.id, row.parentId, () =>
    at === undefined ? noInstant() : venueDateAt(tx, at),
  );
  if (row.parentId !== null) {
    return {
      ...row,
      ...fields,
      categoryId: null,
      unitId: null,
      color: null,
      inherited: await readInherited(tx, row.parentId, rates.get(row.parentId)!),
      modifiers: [],
      variants: [],
    };
  }
  return {
    ...row,
    ...fields,
    inherited: null,
    // `readProductModifiers` keys its map by the LOWER-CASED product id, so an upper-cased
    // `productId` argument would find nothing.
    modifiers: (await readProductModifiers(tx, [productId])).get(productId.toLowerCase()) ?? [],
    variants: (await listProductVariants(tx, productId)).filter((variant) => variant.active),
  };
}

function undated(): Promise<string> {
  throw new Error("saveProductEditor was given no rateDay, and this save writes a takeaway rate");
}

/** No section commits independently: a rejected association rolls back the complete product.
 * `rateDay` gives the day a changed takeaway rate starts from, and is called only when one will be
 * written; `at` is the instant of the read answered after the save ({@link readProductEditor}). */
export async function saveProductEditor(
  tx: Transaction,
  productId: string | null,
  input: unknown,
  fallbackLanguage: string,
  personId: string | null = null,
  rateDay: () => Promise<string> = undated,
  at?: Date,
): Promise<ProductEditorValue> {
  // An update reads the stored row first, because whether the body may leave inherited fields
  // blank depends on it; a create has no stored row and parses first.
  let storedParentId: string | null = null;
  let stored: StoredName | null = null;
  if (productId !== null) {
    const product = await readUpdatedName(tx, productId);
    if (!product) throw new AppError("product.not_found", { productId });
    if (!product.active || product.parentActive === false)
      throw new AppError("product.deleted", { productId });
    storedParentId = product.parentId;
    stored = product;
  }
  const isVariant = storedParentId !== null;
  const value = parseProductEditorInput(input, { isVariant, update: productId !== null });
  if (value.parentId !== undefined && value.parentId !== storedParentId)
    throw new AppError("product.invalid", { field: "parentId" });
  // Deleting saves nothing else from the editor draft.
  if (productId !== null && !value.active) {
    await deleteProducts(tx, [productId], personId);
    return readProductEditor(tx, productId, at);
  }
  if (value.image !== null && !(await mediaImageExists(tx, value.image)))
    throw new AppError("product.invalid", { field: "image", reason: "image.not_found" });
  for (const [index, variant] of value.variants.entries()) {
    if (variant.active && variant.image !== null && !(await mediaImageExists(tx, variant.image)))
      throw new AppError("product.invalid", {
        field: `variants.${index}.image`,
        reason: "image.not_found",
      });
  }
  const venue = await readSettings(tx, VENUE_SETTINGS);
  const config = contentLanguagesOr(savedContentLanguagesIn(venue.doc), fallbackLanguage);
  const body = input as Record<string, unknown>;
  if (productId !== null) {
    const [previous] = await tx
      .select({ customerName: products.customerName })
      .from(products)
      .where(eq(products.id, productId));
    value.customerName =
      body.customerName === undefined
        ? previous!.customerName
        : mergeOptionalTranslations(
            previous!.customerName,
            body.customerName as Record<string, string> | null,
            config,
          );
  }
  // Preserve the supplied maps until merging so a cleared disabled key is still an explicit edit.
  const variantInputs = value.variants.map((variant, index) => ({
    ...variant,
    customerName: (body.variants as Record<string, unknown>[])[index]!.customerName as
      Record<string, string> | null | undefined,
  }));
  // A variant's own save changes one row, which `updateProduct` checks. A product's save is checked
  // here, whole, before anything is written, and the writes below skip their own row-by-row check.
  if (!isVariant)
    await assertFamilyNamesFree(
      tx,
      stored && { product: stored },
      { name: value.name, active: value.active },
      value.variants,
    );
  const edits = body.reviewedNames === undefined ? [] : checkedCells(body.reviewedNames);
  for (const edit of edits) {
    const row =
      edit.id === productId && edit.kind === (isVariant ? "variant" : "product")
        ? value
        : edit.kind === "variant" && !isVariant
          ? value.variants.find((variant) => variant.id === edit.id && variant.active !== false)
          : undefined;
    if (
      !row ||
      !config.languages.includes(edit.language) ||
      (row.customerName?.[edit.language] ?? null) !== edit.text
    )
      throw new AppError("content.translation_invalid", {});
  }
  const corrections = await advanceCorrectionSources(tx, edits, { config, required: [] });
  if (productId === null) {
    const created = await createProductSkippingNameCheck(
      tx,
      {
        categoryId: null,
        name: value.name,
        customerName: value.customerName,
        description: value.description,
        kitchenName: value.kitchenName,
        unitId: value.unitId,
        // The parser refuses a blank on a product with no parent, which every created one is.
        unitPrice: value.unitPrice!,
        takeawayVatRate: value.takeawayVatRate!,
        active: value.active,
        available: value.available ?? true,
        ordering: value.ordering,
        ...(value.image === null ? {} : { image: value.image }),
        ...(value.allergens === null ? {} : { allergens: value.allergens }),
        dietaryDeclarations: value.dietaryDeclarations!,
      },
      // With no venue saved, the create reads the settings again and refuses as `venue.not_found`.
      venue.revision === 0 ? undefined : venue.doc,
    );
    productId = created.id;
  } else {
    await (isVariant ? updateProduct : updateProductSkippingNameCheck)(tx, productId, {
      name: value.name,
      customerName: value.customerName,
      description: value.description,
      kitchenName: value.kitchenName,
      unitId: value.unitId,
      unitPrice: value.unitPrice,
      active: value.active,
      ...(value.available === undefined ? {} : { available: value.available }),
      ordering: value.ordering,
      image: value.image,
      allergens: value.allergens,
      dietaryDeclarations: value.dietaryDeclarations,
    });
    await saveTakeawayVatRate(
      tx,
      productId,
      storedParentId,
      value.takeawayVatRate,
      value.takeawayVatRateWas,
      rateDay,
      venue.revision === 0 ? undefined : venue.doc,
    );
  }
  if (isVariant) {
    // A variant's category and colour are always its parent's, so it stores neither.
    await tx
      .update(products)
      .set({ categoryId: null, color: null, updatedAt: now() })
      .where(eq(products.id, productId));
  } else {
    if (value.categoryId !== null) await readCategory(tx, value.categoryId);
    await tx
      .update(products)
      .set({ categoryId: value.categoryId, color: value.color, updatedAt: now() })
      .where(eq(products.id, productId));
    await writeProductVariantsSkippingNameCheck(tx, productId, variantInputs, config);
    await writeProductModifiers(tx, productId, value.modifiers);
  }
  if (edits.length) {
    await advanceCorrectedSources(tx, corrections);
    await settleReviewedNames(tx, edits);
  }
  return readProductEditor(tx, productId, at);
}

/**
 * An untouched field (`sent` is the rate the editor read, `was`, or today's) writes nothing, so the
 * product's dated rates stay. A change is refused as `product.takeaway_vat_changed` when `was` is
 * missing or is no longer today's rate; otherwise it is written from `rateDay`'s day, null going
 * back to the parent's rate.
 */
async function saveTakeawayVatRate(
  tx: Transaction,
  productId: string,
  parentId: string | null,
  sent: string | null,
  was: string | null | undefined,
  rateDay: () => Promise<string>,
  venue: Parameters<typeof readVenueVatRates>[1],
): Promise<void> {
  if (sent === was) return;
  const rows = await readTakeawayVatRows(tx, productId, parentId);
  const own = rows.own;
  // Without a dated row every day has the one rate, so no day is needed to know today's.
  let day: string | undefined;
  const today =
    own.length === 0
      ? null
      : own.every((entry) => entry.from === null)
        ? own[0]!.rate
        : rateOn(own, (day = await rateDay()));
  if (sent === today) return;
  if (was !== today)
    throw new AppError("product.takeaway_vat_changed", {
      productId,
      field: "takeawayVatRate",
      rate: today,
    });
  // Checked only here, so a rate that has left the pick list can still be sent back untouched.
  if (sent !== null) checkPickableTakeawayVatRate(sent, await readVenueVatRates(tx, venue));
  day ??= await rateDay();
  if (sent === null) await followParentTakeawayVatRateFromRows(tx, rows, day);
  else await setTakeawayVatRateFromRows(tx, rows, day, sent);
}
