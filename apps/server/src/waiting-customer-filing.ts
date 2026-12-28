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
import { readOrderInvoice } from "./cancel-credit.js";
import { fileCustomer, makeFullInvoice } from "./customer-reissue.js";
import type { SaleOriginConfig } from "./trading-context.js";
import { deleteWaitingCustomer } from "./waiting-customer.js";
import type { TillSaleDeps } from "./working-order-context.js";

/** Whether `waiting` is another customer than the one the invoice names now, or that invoice is a
 * receipt: an address staff type is then the new customer's, and only the new invoice goes there. */
export async function movesInvoice(tx: Transaction, waiting: WaitingCustomer): Promise<boolean> {
  const latest = await latestVersionOf(tx, waiting.invoiceSaleId);
  const named = storedCounterparty(await customerOfVersion(tx, latest));
  return named === null || !sameCustomer(named, waiting.customer);
}

/**
 * Files `waiting`, the customer waiting on `billId`, on the bill's invoice as its close leaves it,
 * and sends what that files, then deletes the row; an invoice left at nothing takes no customer.
 * What staff pressed (`cfg.receiptWay`) comes before the way chosen at the change: an address typed
 * takes the new invoice, and every document of the same customer's; Print takes the place of an
 * address. The document the customer keeps is sent under `reopeningId`. `unsent` chooses no way to
 * send, for a close about to be undone.
 */
export async function fileWaitingCustomer(
  tx: Transaction,
  deps: TillSaleDeps,
  cfg: SaleOriginConfig,
  billId: string,
  waiting: WaitingCustomer,
  sending: { personId: string | null; unsent?: true; reopeningId: string },
): Promise<void> {
  const { personId, unsent, reopeningId } = sending;
  const { id: own } = (await readOrderInvoice(tx, billId))!;
  const target = await correctionTargetFor(tx, own);
  if ((await standsAtCents(tx, target)) > 0) {
    const recipient = waiting.customer;
    const by = personId ?? waiting.askedBy;
    const pressed = !unsent && cfg.receiptWay?.billId === billId ? cfg.receiptWay : undefined;
    const printing = pressed?.email === null;
    const address = pressed?.email;
    const typed = address ? ({ medium: "email", recipient: address } as const) : undefined;
    const kept =
      unsent || (printing && waiting.delivery?.way.medium === "email") ? null : waiting.delivery;
    if (!(await correctionTargetNamesACustomer(tx, own))) {
      const chosen = kept?.by === "full_invoice" ? kept.way : ({ medium: "receipt" } as const);
      const credit = unsent ? null : chosen;
      const delivery = typed ? { ...typed, personId: by } : credit;
      const ask = { recipient, delivery, credit, requestKey: reopeningId };
      await makeFullInvoice(tx, deps, cfg, own, ask, by);
    } else {
      const chosen = kept?.by === "customer_change" ? kept.way : undefined;
      const credit = typed && !(await movesInvoice(tx, waiting)) ? typed : undefined;
      await fileCustomer(
        tx,
        unsent || printing ? { ...deps, invoiceEmailAvailable: undefined } : deps,
        cfg,
        { saleId: target, contactId: own },
        { recipient, delivery: typed ?? chosen, credit, requestKey: reopeningId },
        { personId: by, authz: { waitingCustomerOf: billId } },
      );
    }
  }
  // Core reads the approval from the row, so it goes last.
  await deleteWaitingCustomer(tx, billId);
}
