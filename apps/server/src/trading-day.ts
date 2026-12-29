import { and, eq, inArray, sql } from "drizzle-orm";
import { billPayments, readVenueClock, tenders, tipUsedSql, type Transaction } from "@waitron/db";
import { beforeCurrentBusinessDay, earlierBusinessDayCheck } from "@waitron/shared";

export async function receivedOnEarlierDay(
  tx: Transaction,
  receivedAt: string,
  now: Date,
): Promise<boolean> {
  return beforeCurrentBusinessDay(await readVenueClock(tx), receivedAt, now);
}

/** Whether any of `tenderIds` was received before the current trading day: its bill payment's
 * `received_at`, or for a tender with no bill payment its own `settled_at`. */
export async function anyReceivedOnEarlierDay(
  tx: Transaction,
  tenderIds: readonly string[],
  now: Date,
): Promise<boolean> {
  if (tenderIds.length === 0) return false;
  const rows = await tx
    .select({ settledAt: tenders.settledAt, receivedAt: billPayments.receivedAt })
    .from(tenders)
    .leftJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(inArray(tenders.id, [...tenderIds]));
  const earlier = earlierBusinessDayCheck(await readVenueClock(tx), now);
  return rows.some((row) => earlier(row.receivedAt ?? row.settledAt));
}

/** Whether any of `tenderIds` was paid with a tip: cash back from it needs what the tip's would. */
export async function anyTipUsed(tx: Transaction, tenderIds: readonly string[]): Promise<boolean> {
  const rows = await tx
    .select({ id: tenders.id })
    .from(tenders)
    .innerJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(and(inArray(tenders.id, [...tenderIds]), tipUsedSql(sql`${billPayments}`)));
  return rows.length > 0;
}
