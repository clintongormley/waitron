import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { reopenBill } from "./bill-reopen.js";
import { closeReopenedBill, closesAsLastClosed, refuseClosing } from "./bill-reopen-close.js";
import { requireRevisionOf } from "./bill-reopen-state.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";
import type { TillSaleDeps } from "./working-order-context.js";
import "./errors.js";

/** {@link reopenBill}, holding its receipt's discounts again on the bill, for staff to change or pay. */
export async function reopenBillForStaff(
  ...args: Parameters<typeof reopenBill>
): ReturnType<typeof reopenBill> {
  const [tx, , , billId] = args;
  const reopened = await reopenBill(...args);
  await holdReceiptDiscountsAgain(tx, billId);
  return reopened;
}

/** The checks a close on a till and on the Dashboard share, made before looking at what it would
 * file. Returns the bill's party. */
export async function requireClosable(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  billId: string,
  expectedRevision: number,
  personId: string,
): Promise<{ partyId: string | null }> {
  const bill = await requireRevisionOf(tx, billId, expectedRevision);
  await refuseClosing(tx, billId, personId);
  await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
  return bill;
}

/**
 * Refuses `bill.changed_since_last_close`, writing nothing, when closing the reopened bill `billId`
 * would file something: the Dashboard has no till to print it. A refund of its payments alone is
 * not a change, unless it leaves a deposit's receipt to correct. A bill not reopened is refused
 * `bill.not_reopened`.
 */
export async function refuseChangedSinceLastClose(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "backend" | "clock">,
  cfg: SaleOriginConfig,
  billId: string,
): Promise<void> {
  if (!(await isReopenedIn(tx, null, billId)))
    throw new AppError("bill.not_reopened", { workingOrderId: billId });
  if (!(await withWriteUndone(tx, () => closesAsLastClosed(tx, deps, cfg, billId))))
    throw new AppError("bill.changed_since_last_close", { workingOrderId: billId });
}

/** Closes the reopened bill `billId` from the Dashboard as it was last closed, filing nothing. */
export async function closeReopenedOnDashboard(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
  expectedRevision: number,
  personId: string,
): Promise<void> {
  await requireClosable(tx, deps, billId, expectedRevision, personId);
  // The close alone would name another refusal first, or file a deposit's waiting correction.
  await refuseChangedSinceLastClose(tx, deps, cfg, billId);
  await closeReopenedBill(tx, deps, cfg, billId, "unchanged", { personId });
}
