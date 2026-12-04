import { eq, inArray, sql } from "drizzle-orm";
import { workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { VENUE_SERVICE } from "./modules.js";
import { bumpPartyRevision, ensureFamilyBill } from "./parties.js";
import type { OriginConfig } from "./trading-context.js";
import "./errors.js";

type BillStatus = (typeof workingOrders.$inferSelect)["status"];

/** Whether a bill copied from the old box still waits for staff to answer whether its table paid
 * there: a bill that has since settled or ended no longer asks. */
export function isUnansweredCopy(bill: { beforeRestore: boolean; status: BillStatus }): boolean {
  return bill.beforeRestore && (bill.status === "open" || bill.status === "placed");
}

/** Refuses a new payment or invoice on a bill copied from the old box until staff answer whether
 * its table paid there, as the old box may already have charged it; and refuses moving dishes off
 * or onto such a bill, whose answer covers the dishes on it, or closing it. Names the first such bill given. */
export async function refuseUnansweredCopiedBill(
  tx: Transaction,
  workingOrderIds: string[],
): Promise<void> {
  const rows = await tx
    .select({
      id: workingOrders.id,
      beforeRestore: workingOrders.beforeRestore,
      status: workingOrders.status,
    })
    .from(workingOrders)
    .where(inArray(workingOrders.id, workingOrderIds));
  const unanswered = new Set(rows.filter(isUnansweredCopy).map(({ id }) => id));
  const workingOrderId = workingOrderIds.find((id) => unanswered.has(id));
  if (workingOrderId !== undefined)
    throw new AppError("copied_bill.unanswered", { workingOrderId });
}

/** Ends a copied bill as paid on the old box, keeping any receipt it holds: a party left with no
 * bill gets a fresh one. Returns the bill's new revision. */
export async function endCopiedBillAsPaid(
  tx: Transaction,
  cfg: OriginConfig,
  billId: string,
  partyId: string | null,
): Promise<number> {
  const [ended] = await tx
    .update(workingOrders)
    .set({ status: "abandoned", revision: sql`${workingOrders.revision} + 1` })
    .where(eq(workingOrders.id, billId))
    .returning({ revision: workingOrders.revision });
  if (partyId !== null) {
    await ensureFamilyBill(tx, cfg, partyId);
    await bumpPartyRevision(tx, partyId);
  }
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);
  return ended!.revision;
}
