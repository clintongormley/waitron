import { correctionTargetFor, readWaitingCustomers, type WaitingCustomer } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import type { SaleId } from "@waitron/shared";
import { closeReopenedBill } from "./bill-reopen-close.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { bumpPartyRevision, partyOfOrder } from "./parties.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";
import { deleteWaitingCustomer, storeWaitingCustomer } from "./waiting-customer.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { bumpRevisionKeepingPayment } from "./working-order-edit-state.js";

/** What changing the customer of a reopened bill answers: the customer waits for its close, or was
 * changed back to the one its invoice names, so nobody does. */
export interface WaitingChange {
  kind: "waiting" | "changed_back";
  invoiceSaleId?: undefined;
}

/** The customer waiting on a reopened bill, and how staff chose to send their invoice unless by
 * email, whose address only `readCorrectionDue` may show. */
export interface WaitingView {
  customer: WaitingCustomer["customer"];
  delivery?: NonNullable<WaitingCustomer["delivery"]>["way"];
}

export function waitingViewOf(waiting: WaitingCustomer | undefined): { waiting?: WaitingView } {
  if (waiting === undefined) return {};
  const { customer, delivery } = waiting;
  const way = delivery !== null && delivery.way.medium !== "email" ? delivery.way : undefined;
  return { waiting: { customer, ...(way && { delivery: way }) } };
}

/** The bill of `billIds` still reopened whose invoice `saleId` is, that invoice as corrections
 * are filed against it, and who waits on the bill; undefined for a closed bill, or another document
 * of a reopened one. */
export async function reopenedBillOf(
  tx: Transaction,
  saleId: SaleId,
  billIds: readonly string[],
): Promise<
  { billId: string; invoiceSaleId: SaleId; waiting: WaitingCustomer | undefined } | undefined
> {
  for (const billId of billIds) {
    if (!(await isReopenedIn(tx, null, billId))) continue;
    const invoiceSaleId = await correctionTargetFor(tx, saleId);
    const own = (await readOrderInvoice(tx, billId))!.id;
    if ((await correctionTargetFor(tx, own)) !== invoiceSaleId) continue;
    const waiting = (await readWaitingCustomers(tx, [billId])).get(billId);
    return { billId, invoiceSaleId, waiting };
  }
  return undefined;
}

/**
 * Makes `waiting` wait on the reopened bill, in place of whoever waited, filing nothing. First closes
 * the bill as it stands, a full invoice's with its new customer waiting, and runs `file`, which files
 * a customer the close did not and answers what filing them took, then undoes both: whatever either
 * refuses is refused now, but for a discount that no longer holds. Money owed or paid over refuses
 * nothing, except payments on account worth more than the dishes (`bill.overpaid`), which leave the
 * invoice at nothing.
 */
export async function leaveWaiting(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: DeviceRequestConfig,
  { billId, ...waiting }: Omit<WaitingCustomer, "files"> & { billId: string },
  file: (deps: TillSaleDeps) => Promise<WaitingCustomer["files"]>,
): Promise<WaitingChange> {
  const trying = { ...deps, log: undefined, invoiceEmailAvailable: undefined };
  const files = await withWriteUndone(tx, async () => {
    // The close itself names them on the dishes' correction of a full invoice the authority refused.
    if (waiting.approvedBy === null) await deleteWaitingCustomer(tx, billId);
    else await storeWaitingCustomer(tx, billId, { ...waiting, files: "new" });
    const operator = { personId: waiting.askedBy };
    const how = { asked: false, unsent: true } as const;
    await closeReopenedBill(tx, trying, cfg, billId, "printed", operator, undefined, how);
    return file(trying);
  });
  await storeWaitingCustomer(tx, billId, { ...waiting, files });
  await raiseRevisions(tx, billId);
  return { kind: "waiting" };
}

/** Leaves nobody waiting on the reopened bill. */
export async function changeBack(tx: Transaction, billId: string): Promise<WaitingChange> {
  await deleteWaitingCustomer(tx, billId);
  await raiseRevisions(tx, billId);
  return { kind: "changed_back" };
}

/** So that other tills read the bill again. */
export async function raiseRevisions(tx: Transaction, billId: string): Promise<void> {
  await bumpRevisionKeepingPayment(tx, [billId]);
  const partyId = await partyOfOrder(tx, billId);
  if (partyId !== null) await bumpPartyRevision(tx, partyId);
}
