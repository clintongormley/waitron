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

export async function laterPaymentFacts(
  tx: Transaction,
  ids: readonly string[],
  found: { id: string }[],
) {
  const missing = ids.filter((id) => !found.some((row) => row.id === id));
  if (!missing.length) return [];
  return tx
    .select({
      id: billPayments.id,
      tipUsed: tipUsedSql(sql`${billPayments}`),
      method: billPayments.method,
      receivedAt: billPayments.receivedAt,
    })
    .from(billPayments)
    .where(inArray(billPayments.id, missing));
}

/** What the refund rule asks of `tenderIds`: whether any was received before the current trading
 * day, by its bill payment's `received_at`, or for a tender with no bill payment its own
 * `settled_at`; and whether the refund takes from a tip, or gives a payment made with one back. */
export async function refundedTenderFacts(
  tx: Transaction,
  tenderIds: readonly string[],
  now: Date,
  includesTip: boolean,
): Promise<{ receivedOnEarlierDay: boolean; includesTip: boolean }> {
  if (tenderIds.length === 0) return { receivedOnEarlierDay: false, includesTip };
  const rows = await tx
    .select({
      id: tenders.id,
      settledAt: tenders.settledAt,
      receivedAt: billPayments.receivedAt,
      tipUsed: tipUsedSql(sql`${billPayments}`),
    })
    .from(tenders)
    .leftJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(inArray(tenders.id, [...tenderIds]));
  const earlier = earlierBusinessDayCheck(await readVenueClock(tx), now);
  const later = await laterPaymentFacts(tx, tenderIds, rows);
  return {
    receivedOnEarlierDay:
      rows.some((row) => earlier(row.receivedAt ?? row.settledAt)) ||
      later.some((row) => row.receivedAt !== null && earlier(row.receivedAt)),
    includesTip: includesTip || rows.some((row) => row.tipUsed) || later.some((row) => row.tipUsed),
  };
}
