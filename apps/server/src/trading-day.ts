import { eq, inArray, sql } from "drizzle-orm";
import { billPayments, readVenueClock, tenders, tipUsedSql, type Transaction } from "@waitron/db";
import { beforeCurrentBusinessDay, earlierBusinessDayCheck } from "@waitron/shared";

export async function receivedOnEarlierDay(
  tx: Transaction,
  receivedAt: string,
  now: Date,
): Promise<boolean> {
  return beforeCurrentBusinessDay(await readVenueClock(tx), receivedAt, now);
}

/** What the refund rule asks of `tenderIds`: whether any was received before the current trading
 * day, by its bill payment's `received_at`, or for a tender with no bill payment its own
 * `settled_at`; and whether the refund takes from a tip, as one of a payment made with one does. */
export async function refundedTenderFacts(
  tx: Transaction,
  tenderIds: readonly string[],
  now: Date,
  includesTip: boolean,
): Promise<{ receivedOnEarlierDay: boolean; includesTip: boolean }> {
  if (tenderIds.length === 0) return { receivedOnEarlierDay: false, includesTip };
  const rows = await tx
    .select({
      settledAt: tenders.settledAt,
      receivedAt: billPayments.receivedAt,
      tipUsed: tipUsedSql(sql`${billPayments}`),
    })
    .from(tenders)
    .leftJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(inArray(tenders.id, [...tenderIds]));
  const earlier = earlierBusinessDayCheck(await readVenueClock(tx), now);
  return {
    receivedOnEarlierDay: rows.some((row) => earlier(row.receivedAt ?? row.settledAt)),
    includesTip: includesTip || rows.some((row) => row.tipUsed),
  };
}
