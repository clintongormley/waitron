import { and, eq } from "drizzle-orm";
import {
  correctionTargetFor,
  customerOfVersion,
  latestVersionOf,
  readWaitingCustomers,
  storedCounterparty,
} from "@waitron/core";
import { sameCustomer } from "@waitron/country-packs";
import {
  billPayments,
  withRecoverableWrite,
  type InvoiceCorrectionDelivery,
  type Transaction,
} from "@waitron/db";
import { compareDecimal, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { ZERO } from "./bill-allocation.js";
import { readBillBalance } from "./bill-balance.js";
import { readOrderInvoice } from "./cancel-credit.js";
import { readEmailNow } from "./corrective-delivery.js";
import { readCloseDelivery } from "./party-bill-reopen.js";
import { chosenDelivery } from "./reopened-advance-correction.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { waitsForAnother } from "./waiting-customer.js";
import type { TillSaleDeps } from "./working-order-context.js";

/** The address `chosen` names, or with no choice {@link readCloseDelivery}'s, when this box can
 * email it now. */
export async function readEmailTo(
  tx: Transaction,
  deps: Pick<TillSaleDeps, "invoiceEmailAvailable">,
  billId: string,
  chosen?: { email: string | null },
): Promise<string | null> {
  const { newest, emailedTo } = (await readCloseDelivery(tx, billId))!;
  const address = chosen === undefined ? emailedTo : chosen.email;
  if (address === null) return null;
  return (await readEmailNow(tx, deps, newest)).emailAvailable ? address : null;
}

/** {@link readEmailTo}, or none, logged, when it cannot be read. */
export async function readEmailToOrWarn(
  tx: Transaction,
  deps: TillSaleDeps,
  billId: string,
  chosen?: { email: string | null },
): Promise<string | null> {
  return withRecoverableWrite(
    tx,
    () => readEmailTo(tx, deps, billId, chosen),
    () => {
      warnOfClose(deps, "bill.reopened_close_email_unread", { billId });
      return null;
    },
  );
}

/** The way staff pressed, for the correction of a payment's own receipt: only on a bill with that one
 * payment and no other customer waiting, whose own invoice names no other customer than the receipt,
 * since an address typed may otherwise be somebody else's, and an email only when this box can email
 * it now. With money still owed and nobody waiting, the address typed is for the receipt that asks for
 * it, so a receipt that names a customer does not go there. */
export async function pressedForOnlyPayer(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
  correcting: { billPaymentId: string; receiptId: string },
): Promise<InvoiceCorrectionDelivery | undefined> {
  const choice = cfg.receiptWay;
  if (choice?.billId !== billId) return undefined;
  const received = await tx
    .select({ id: billPayments.id })
    .from(billPayments)
    .where(and(eq(billPayments.workingOrderId, billId), eq(billPayments.state, "received")));
  if (received.length !== 1 || received[0]!.id !== correcting.billPaymentId) return undefined;
  const waiting = (await readWaitingCustomers(tx, [billId])).get(billId);
  if (waiting !== undefined && (await waitsForAnother(tx, waiting))) return undefined;
  const own = await customerNamedOn(tx, (await readOrderInvoice(tx, billId))!.id);
  const payer = await customerNamedOn(tx, brandSaleId(correcting.receiptId));
  if (own !== null && payer !== null && !sameCustomer(own, payer)) return undefined;
  if (choice.email !== null) {
    if (payer !== null && waiting === undefined && (await owesMoney(tx, billId))) return undefined;
    if ((await readEmailToOrWarn(tx, deps, billId, choice)) === null) return undefined;
  }
  return chosenDelivery(tx, cfg, choice);
}

export async function owesMoney(tx: Transaction, billId: string): Promise<boolean> {
  const { outstanding } = await readBillBalance(tx, billId, { now: null });
  return compareDecimal(outstanding, ZERO) > 0;
}

/** The customer the latest version of `saleId`, or of the full invoice made from it, names. */
async function customerNamedOn(tx: Transaction, saleId: SaleId) {
  const latest = await latestVersionOf(tx, await correctionTargetFor(tx, saleId));
  return storedCounterparty(await customerOfVersion(tx, latest));
}

/** Logs `event` about a close. */
export function warnOfClose(
  deps: Pick<TillSaleDeps, "log">,
  event: string,
  fields: Record<string, unknown>,
): void {
  try {
    deps.log?.("warn", event, fields);
  } catch {
    // Reporting must not undo the close.
  }
}
