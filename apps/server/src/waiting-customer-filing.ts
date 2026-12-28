import {
  correctionTargetFor,
  correctionTargetNamesACustomer,
  customerOfVersion,
  latestVersionOf,
  standsAtCents,
  storedCounterparty,
  type WaitingCustomer,
} from "@waitron/core";
import { sameCustomer } from "@waitron/country-packs";
import type { Transaction } from "@waitron/db";
import type { SaleId } from "@waitron/shared";
import { readOrderInvoice } from "./cancel-credit.js";
import { fileCustomer, makeFullInvoice } from "./customer-reissue.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { deleteWaitingCustomer } from "./waiting-customer.js";
import type { TillSaleDeps } from "./working-order-context.js";

/** Whether `waiting` is another customer than their bill's invoice names, or takes a new invoice: an
 * address given for them then gets no document of the one it names. */
export async function waitsForAnother(tx: Transaction, waiting: WaitingCustomer): Promise<boolean> {
  const { files, invoiceSaleId, customer } = waiting;
  const latest = await customerOfVersion(tx, await latestVersionOf(tx, invoiceSaleId));
  return files === "new" || !sameCustomer(storedCounterparty(latest)!, customer);
}

/**
 * Files `waiting`, the customer waiting on `billId`, on the bill's invoice as its close leaves it,
 * and sends what that files, then deletes the row; an invoice left at nothing takes no customer.
 * What staff pressed (`cfg.receiptWay`) comes before the way chosen at the change: an address typed
 * takes the invoice the customer keeps, and any credit unless {@link waitsForAnother};
 * Print takes the place of an address. A receipt's credit goes on receipt paper. The document the
 * customer keeps is sent under `reopeningId`, unless with no till it prints on the department's
 * receipt printer. `unsent`, for a close about to be undone, asks nothing about email.
 */
export async function fileWaitingCustomer(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
  waiting: WaitingCustomer,
  sending: { personId: string | null; unsent?: true; reopeningId: string; filed?: SaleId },
): Promise<void> {
  const { personId, unsent, reopeningId, filed } = sending;
  const { id: own } = (await readOrderInvoice(tx, billId))!;
  const target = await correctionTargetFor(tx, own);
  if ((await standsAtCents(tx, target)) > 0) {
    const recipient = waiting.customer;
    const by = personId ?? waiting.askedBy;
    const pressed = !unsent && cfg.receiptWay?.billId === billId ? cfg.receiptWay : undefined;
    const noEmail = unsent === true || pressed?.email === null;
    const address = pressed?.email;
    const typed = address ? ({ medium: "email", recipient: address } as const) : undefined;
    const kept = noEmail && waiting.delivery?.way.medium === "email" ? null : waiting.delivery;
    if (!(await correctionTargetNamesACustomer(tx, own))) {
      const credit = unsent ? null : ({ medium: "receipt" } as const);
      const chosen = kept?.by === "full_invoice" ? kept.way : credit;
      const delivery = typed ? { ...typed, personId: by } : chosen;
      const ask = { recipient, delivery, credit, requestKey: reopeningId };
      await makeFullInvoice(tx, deps, cfg, own, ask, by);
    } else {
      const chosen = kept?.by === "customer_change" ? kept.way : undefined;
      const credit = (await waitsForAnother(tx, waiting)) ? undefined : typed;
      await fileCustomer(
        tx,
        noEmail ? { ...deps, invoiceEmailAvailable: undefined } : deps,
        cfg,
        { saleId: target, contactId: own },
        { recipient, delivery: typed ?? chosen, credit, requestKey: reopeningId, filed },
        { personId: by, authz: { waitingCustomerOf: billId } },
      );
    }
  }
  // Core reads the approval from the row, so it goes last.
  await deleteWaitingCustomer(tx, billId);
}
