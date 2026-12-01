import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  newId,
  products,
  productTakeawayVatRates,
  recordActivity,
  takeawayVatCorrections,
  type Transaction,
} from "@waitron/db";
import { stringToBasisPoints } from "@waitron/shared";
import { batches, oneBoundList } from "./batches.js";

export interface TakeawayVatCorrection {
  readonly from: string;
  readonly rate: string;
  readonly today: string;
  readonly personId: string;
  readonly at: Date;
}

/**
 * Records that `productIds` were at `rate` from `from`, a day before `today`, under one new
 * recording id, which it returns. Each product is recorded with every variant of it that has no rows
 * of its own, deleted or not, so a variant later given its own rate does not change what was
 * recorded. Writes no rate: the caller writes the rate from today.
 */
export async function recordTakeawayVatCorrection(
  tx: Transaction,
  productIds: readonly string[],
  { from, rate, today, personId, at }: TakeawayVatCorrection,
): Promise<string> {
  const followers = await tx
    .select({ id: products.id })
    .from(products)
    .leftJoin(productTakeawayVatRates, eq(productTakeawayVatRates.productId, products.id))
    .where(
      and(
        inArray(products.parentId, oneBoundList(productIds)),
        isNull(productTakeawayVatRates.productId),
      ),
    );
  const covered = [...new Set([...productIds, ...followers.map((row) => row.id)])];
  const recordingId = newId();
  const recordedAt = at.toISOString();
  const basisPoints = stringToBasisPoints(rate);
  for (const batch of batches(covered))
    await tx.insert(takeawayVatCorrections).values(
      batch.map((productId) => ({
        recordingId,
        productId,
        startsOn: from,
        rate: basisPoints,
        recordedOn: today,
        recordedAt,
        recordedBy: personId,
      })),
    );
  for (const productId of covered)
    await recordActivity(tx, {
      kind: "product.takeaway_vat_corrected",
      subjectId: productId,
      personId,
      data: { from, rate, recordingId },
      at,
    });
  return recordingId;
}
