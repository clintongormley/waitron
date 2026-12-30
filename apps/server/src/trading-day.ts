import { eq, inArray } from "drizzle-orm";
import { billPayments, readVenueClock, tenders, type Transaction } from "@waitron/db";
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
      method: billPayments.method,
      receivedAt: billPayments.receivedAt,
    })
    .from(billPayments)
    .where(inArray(billPayments.id, missing));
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
    .select({ id: tenders.id, settledAt: tenders.settledAt, receivedAt: billPayments.receivedAt })
    .from(tenders)
    .leftJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
    .where(inArray(tenders.id, [...tenderIds]));
  const earlier = earlierBusinessDayCheck(await readVenueClock(tx), now);
  if (rows.some((row) => earlier(row.receivedAt ?? row.settledAt))) return true;
  return (await laterPaymentFacts(tx, tenderIds, rows)).some(
    (row) => row.receivedAt !== null && earlier(row.receivedAt),
  );
}
