import { eq } from "drizzle-orm";
import { workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { guardPathParty, refuseClosedBill, type BillCommand } from "./bill-actions.js";
import { requireBillEditors } from "./bill-editing.js";
import { refuseBillWithPayments } from "./bill-payment-rows.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { VENUE_SERVICE } from "./modules.js";
import type { BillEditExpected } from "./order-drafts.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { TradingContext } from "./trading-context.js";
import { bumpRevision } from "./working-order-edit-state.js";
import "./errors.js";

/**
 * Close a party's open bill that has no dishes, no unsent dishes and no payment, which files
 * nothing: it is marked `abandoned`, as a bill merged away is. The table stays seated.
 */
export async function closeEmptyBill(
  tx: Transaction,
  cfg: TradingContext,
  billId: string,
  command: BillCommand & { expectedEdits: BillEditExpected[]; admission: TradingAdmission },
): Promise<{ state: "bill_closed" }> {
  await requireEconomicWrite(tx, cfg, command.admission);
  const { partyId, status } = await guardPathParty(tx, billId, command);
  if (partyId === null) throw new AppError("bill.other_party", { workingOrderId: billId });
  refuseClosedBill(billId, status);
  await refuseBillWithPayments(tx, billId);
  await refuseUnansweredCopiedBill(tx, [billId]);
  // Sending a dish leaves the party's revision alone, so a dish sent from another till since this
  // one read the bill is found only here.
  const [line] = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .limit(1);
  if (line !== undefined) throw new AppError("bill.not_empty", { workingOrderId: billId });
  await requireBillEditors(tx, [billId], command.operatorId, command.expectedEdits);
  await assertBillHasNoUnsent(tx, billId);

  await bumpRevision(tx, [billId]);
  await tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, billId));
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);
  return { state: "bill_closed" };
}
