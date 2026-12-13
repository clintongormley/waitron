import { eq } from "drizzle-orm";
import { parties, unpaidDepartures, type Transaction } from "@waitron/db";
import { AppError, type SaleId } from "@waitron/shared";
import "./errors.js";

/**
 * Whether a Reopen bill request names a table or the counter for the reopened bill, which a bill
 * left unpaid needs once its party has closed and any other bill refuses. `"either"` asks only
 * whether the bill can be reopened at its own table or onto one of those.
 */
export type ReopenPlace = "named" | "unnamed" | "either";

/**
 * Why Reopen bill refuses the bill `workingOrderId`, of the party `partyId` and printed as
 * `invoiceId`, for the bill's own state and `place`; undefined when they admit it. Refusals staff
 * can clear and then reopen (a payment under way, a refund pending, dishes not served) are not read
 * here.
 */
export async function billReopenRefusal(
  tx: Transaction,
  workingOrderId: string,
  partyId: string | null,
  invoiceId: SaleId | undefined,
  place: ReopenPlace,
): Promise<AppError | undefined> {
  if (partyId === null) return new AppError("bill.not_at_table", { workingOrderId });
  const leftClosed =
    place !== "either" && (await leftUnpaidPartyClosed(tx, workingOrderId, partyId));
  if (place === "unnamed" && leftClosed)
    return new AppError("bill.left_unpaid", { workingOrderId });
  if (invoiceId === undefined) return new AppError("bill.not_issued", { workingOrderId });
  if (place === "named" && !leftClosed)
    return new AppError("management.request_invalid", { field: "to" });
  return undefined;
}

/** Whether the bill `workingOrderId` was left unpaid and its party `partyId` has since closed: the
 * one bill Reopen bill takes onto a table or the counter the request names. */
async function leftUnpaidPartyClosed(
  tx: Transaction,
  workingOrderId: string,
  partyId: string,
): Promise<boolean> {
  const [departure] = await tx
    .select({ partyState: parties.state })
    .from(unpaidDepartures)
    .innerJoin(parties, eq(parties.id, partyId))
    .where(eq(unpaidDepartures.workingOrderId, workingOrderId));
  return departure !== undefined && departure.partyState !== "open";
}

/** Refuses the bill `billId` once it is recorded as left unpaid. */
export async function refuseLeftUnpaid(tx: Transaction, billId: string): Promise<void> {
  const [departure] = await tx
    .select({ id: unpaidDepartures.id })
    .from(unpaidDepartures)
    .where(eq(unpaidDepartures.workingOrderId, billId));
  if (departure !== undefined) throw new AppError("bill.left_unpaid", { workingOrderId: billId });
}
