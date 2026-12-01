import { and, eq, inArray, isNull, max } from "drizzle-orm";
import {
  insertInChunks,
  newId,
  products,
  productTakeawayVatRates,
  recordActivities,
  takeawayVatCorrections,
  type Transaction,
} from "@waitron/db";
import { stringToBasisPoints } from "@waitron/shared";
import { oneBoundList } from "./batches.js";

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
 * recorded. The recording's `recording_seq` is one more than any before it: the write transaction
 * holds the database's write lock, so no other recording can take the same number. A recording of
 * the same products, `from` and `rate` already saved on `today`, as a save sent again after its
 * answer was lost makes, is answered with its id and nothing is written. Writes no rate: the caller
 * writes the rate from today.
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
  const basisPoints = stringToBasisPoints(rate);
  const existing = await sameRecording(tx, covered, from, basisPoints, today);
  if (existing !== undefined) return existing;
  const recordingId = newId();
  const [last] = await tx
    .select({ seq: max(takeawayVatCorrections.recordingSeq) })
    .from(takeawayVatCorrections);
  const recordingSeq = (last?.seq ?? 0) + 1;
  const recordedAt = at.toISOString();
  await insertInChunks(
    tx,
    takeawayVatCorrections,
    covered.map((productId) => ({
      recordingId,
      recordingSeq,
      productId,
      startsOn: from,
      rate: basisPoints,
      recordedOn: today,
      recordedAt,
      recordedBy: personId,
    })),
  );
  await recordActivities(
    tx,
    covered.map((productId) => ({
      kind: "product.takeaway_vat_corrected" as const,
      subjectId: productId,
      personId,
      data: { from, rate, recordingId },
      at,
    })),
  );
  return recordingId;
}

/** The recording saved on `today` that covers exactly `covered` from `from` at `rate`, if any. */
async function sameRecording(
  tx: Transaction,
  covered: readonly string[],
  from: string,
  rate: number,
  today: string,
): Promise<string | undefined> {
  const rows = await tx
    .select({
      recordingId: takeawayVatCorrections.recordingId,
      productId: takeawayVatCorrections.productId,
    })
    .from(takeawayVatCorrections)
    .where(
      and(
        eq(takeawayVatCorrections.recordedOn, today),
        eq(takeawayVatCorrections.startsOn, from),
        eq(takeawayVatCorrections.rate, rate),
      ),
    );
  const recordings = new Map<string, Set<string>>();
  for (const { recordingId, productId } of rows)
    recordings.set(recordingId, (recordings.get(recordingId) ?? new Set()).add(productId));
  const wanted = new Set(covered);
  for (const [recordingId, recorded] of recordings)
    if (recorded.size === wanted.size && [...recorded].every((id) => wanted.has(id)))
      return recordingId;
  return undefined;
}
