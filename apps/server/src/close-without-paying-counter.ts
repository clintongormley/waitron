import { eq, sql } from "drizzle-orm";
import { unpaidDepartures, workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { isUnansweredCopy } from "./copied-bill-mark.js";
import type { FamilyBill } from "./parties.js";
import "./errors.js";

/** What closing without paying reads of the bill it closes and of its party's other bills. */
export type ClosingBill = Pick<
  FamilyBill,
  "workingOrderId" | "status" | "lines" | "leftUnpaid" | "fromCopy"
>;

/** The bill `billId`, of no party, as {@link readBillsOfParties} reads a party's bill. */
export async function readCounterBill(tx: Transaction, billId: string): Promise<ClosingBill> {
  const [row] = await tx
    .select({
      workingOrderId: workingOrders.id,
      status: workingOrders.status,
      beforeRestore: workingOrders.beforeRestore,
      leftUnpaid: sql<boolean>`${unpaidDepartures.id} is not null`.mapWith(Boolean),
      lines: sql<number>`count(${workingOrderLines.id})`,
    })
    .from(workingOrders)
    .leftJoin(unpaidDepartures, eq(unpaidDepartures.workingOrderId, workingOrders.id))
    .leftJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
    .where(eq(workingOrders.id, billId))
    .groupBy(workingOrders.id);
  const { beforeRestore, ...bill } = row!;
  return { ...bill, ...(isUnansweredCopy(row!) ? { fromCopy: true as const } : {}) };
}

/**
 * Refuses a close sent with a revision other than the one read: the party's for a bill at a table,
 * the bill's own for one with none. A revision of the other kind means the bill moved since the
 * till read it.
 */
export function refuseStaleRevision(
  billId: string,
  read: { partyId: string | null; revision: number; billRevision: number },
  sent: { expectedPartyRevision?: number; expectedRevision?: number },
): void {
  const { partyId, revision } = read;
  const expected = partyId === null ? sent.expectedRevision : sent.expectedPartyRevision;
  if (expected === revision) return;
  if (partyId !== null && expected !== undefined)
    throw new AppError("party.out_of_date", { partyId, revision });
  throw new AppError("working_order.out_of_date", {
    workingOrderId: billId,
    revision: read.billRevision,
  });
}
