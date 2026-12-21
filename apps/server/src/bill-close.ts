import { deleteDiscountsHeldOn } from "@waitron/adjustments";
import { and, eq, inArray, ne } from "drizzle-orm";
import { workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { guardPathParty, refuseClosedBill, type BillCommand } from "./bill-actions.js";
import { giveAmountSharesBack } from "./bill-discounts-moves.js";
import { requireBillEditors } from "./bill-editing.js";
import { refuseBillWithPayments } from "./bill-payment-rows.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { VENUE_SERVICE } from "./modules.js";
import { partyFamily } from "./parties.js";
import { refuseReopenedBills } from "./reopened-party-guard.js";
import type { BillEditExpected } from "./order-drafts.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { TradingContext } from "./trading-context.js";
import { bumpRevision } from "./working-order-edit-state.js";
import "./errors.js";

/**
 * Close a party's open bill that has no dishes, no unsent dishes and no payment, which files
 * nothing: it is marked `abandoned`, as a bill merged away is. The table stays seated, so the
 * party's last bill shown is refused: only Finish table frees the table (owner, 2 Dec).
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
  await refuseReopenedBills(tx, [billId]);
  await refuseBillWithPayments(tx, billId);
  await refuseUnansweredCopiedBill(tx, [billId]);
  const [line] = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .limit(1);
  if (line !== undefined) throw new AppError("bill.not_empty", { workingOrderId: billId });
  await requireBillEditors(tx, [billId], command.operatorId, command.expectedEdits);
  await assertBillHasNoUnsent(tx, billId);
  // Mirrors the till's offer rule: Close this bill sits only beside another bill the party shows.
  const [other] = await tx
    .select({ id: workingOrders.id })
    .from(workingOrders)
    .where(
      and(
        inArray(workingOrders.partyId, await partyFamily(tx, partyId)),
        ne(workingOrders.id, billId),
        ne(workingOrders.status, "abandoned"),
      ),
    )
    .limit(1);
  if (other === undefined) throw new AppError("bill.last_bill", { workingOrderId: billId });

  await bumpRevision(tx, [billId]);
  await giveAmountSharesBack(tx, billId);
  await deleteDiscountsHeldOn(tx, billId);
  await tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, billId));
  await VENUE_SERVICE.withdrawPendingDepartmentTransfers(tx, [billId]);
  return { state: "bill_closed" };
}
