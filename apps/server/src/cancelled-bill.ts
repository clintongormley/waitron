import { eq, sql } from "drizzle-orm";
import { orderAmendments, workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import "./errors.js";
import { clearBillRequestIfPaid } from "./bill-request.js";
import type { Logger } from "./logger.js";
import { bumpPartyRevision, ensureFamilyBill } from "./parties.js";
import type { OriginConfig } from "./trading-context.js";

/** Whether the `working_orders` row a query reads was cancelled, ended or not. `${workingOrders}.id`
 * keeps the id qualified, so the subquery cannot capture it. */
export const CANCELLED = sql<boolean>`exists (select 1 from ${orderAmendments} as cancelled
    where cancelled.working_order_id = ${workingOrders}.id
      and cancelled.kind = 'order_cancelled')`.mapWith(Boolean);

/** {@link CANCELLED} for one bill. One still `placed` waits for its guests' money to be given back. */
export async function isCancelled(tx: Transaction, billId: string): Promise<boolean> {
  const [bill] = await tx
    .select({ cancelled: CANCELLED })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  return bill?.cancelled === true;
}

/** Refuses a dish, payment, Pay later or Print the bill on a cancelled bill. */
export async function refuseCancelledBill(tx: Transaction, billId: string): Promise<void> {
  if (await isCancelled(tx, billId))
    throw new AppError("bill.nothing_outstanding", { workingOrderId: billId });
}

/** Ends a cancelled bill holding no money, leaving its table a bill. */
export async function endCancelledBill(
  tx: Transaction,
  cfg: OriginConfig,
  { billId, partyId }: { billId: string; partyId: string | null },
  log: Logger | undefined,
): Promise<void> {
  await tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, billId));
  await clearBillRequestIfPaid(tx, billId, log);
  if (partyId !== null && (await ensureFamilyBill(tx, cfg, partyId)))
    await bumpPartyRevision(tx, partyId);
}
