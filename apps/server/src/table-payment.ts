import { codeOf, type Logger } from "@waitron/server-kit";
import type { Transaction } from "@waitron/db";
import { readPaymentsSettings } from "@waitron/payments";
import { sumUpConnectedIn } from "./outside-card.js";

export interface TablePaymentDeps {
  log?: Logger;
  paymentsEnabled?: boolean;
  /** False on a practice box, whose guests' own pages refuse to pay. */
  takesOnlinePayments?: boolean;
  invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>;
}

export async function tableReceiptEmailAvailable(tx: Transaction, deps: TablePaymentDeps) {
  try {
    return (await deps.invoiceEmailAvailable?.(tx)) === true;
  } catch (error) {
    deps.log?.("warn", "invoice_delivery.email_check_failed", { errorCode: codeOf(error) });
    return false;
  }
}

export async function phonePaymentAvailable(tx: Transaction, deps?: TablePaymentDeps) {
  return (
    !!deps &&
    deps.takesOnlinePayments !== false &&
    (await tablePaymentOffered(tx, deps.paymentsEnabled)) &&
    tableReceiptEmailAvailable(tx, deps)
  );
}

export async function tablePaymentOffered(tx: Transaction, paymentsEnabled?: boolean) {
  const { doc } = await readPaymentsSettings(tx);
  return doc.phonePayment === true && sumUpConnectedIn(tx, doc.providers, paymentsEnabled);
}
