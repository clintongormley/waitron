import { eq, inArray } from "drizzle-orm";
import { billPayments, readVenueClock, tenders, type Transaction } from "@waitron/db";
import { beforeCurrentBusinessDay } from "@waitron/shared";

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
  const clock = await readVenueClock(tx);
  return rows.some((row) => beforeCurrentBusinessDay(clock, row.receivedAt ?? row.settledAt, now));
}
