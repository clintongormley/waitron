import { eq } from "drizzle-orm";
import type { AreaVatRates } from "@waitron/country-packs";
import { products, type Transaction } from "@waitron/db";
import { AppError, stringToBasisPoints } from "@waitron/shared";
import { createProductSkippingNameCheck } from "./operations.js";
import { clearTakeawayVatRates, readVenueVatRates } from "./takeaway-vat-rates.js";
import "./errors.js";

/** The hidden product key of a custom item whose takeaway rate nobody chose. */
export const UNCHOSEN_KEY = "unchosen";

/**
 * The id of the hidden product behind a custom item taken away at `takeawayRateBp`, or, for null,
 * one whose takeaway rate nobody chose; created on first use. `rates`, when given, are the area's
 * rates the caller has already read.
 */
export async function customItemProduct(
  tx: Transaction,
  takeawayRateBp: number | null,
  rates?: Pick<AreaVatRates, "pickable">,
): Promise<string> {
  const rate =
    takeawayRateBp === null
      ? undefined
      : pickableRate(rates ?? (await readVenueVatRates(tx)), takeawayRateBp);
  const customItemKey = takeawayRateBp === null ? UNCHOSEN_KEY : String(takeawayRateBp);
  const [found] = await tx
    .select({ id: products.id })
    .from(products)
    .where(eq(products.customItemKey, customItemKey));
  if (found !== undefined) return found.id;
  const { id } = await createProductSkippingNameCheck(tx, {
    name: "Custom item",
    categoryId: null,
    unitId: null,
    unitPrice: "0.00",
    // The exception to the VAT model: no later dated rate, so an item taken away files the rate
    // staff chose.
    takeawayVatRate: rate,
  });
  if (rate === undefined) await clearTakeawayVatRates(tx, id);
  await tx.update(products).set({ customItemKey }).where(eq(products.id, id));
  return id;
}

function pickableRate(
  { pickable }: Pick<AreaVatRates, "pickable">,
  takeawayRateBp: number,
): string {
  const rate = pickable.find((picked) => stringToBasisPoints(picked) === takeawayRateBp);
  if (rate === undefined)
    throw new AppError("management.request_invalid", { field: "takeawayRateBp" });
  return rate;
}
