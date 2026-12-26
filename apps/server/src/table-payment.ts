import type { Transaction } from "@waitron/db";
import { readPaymentsSettings } from "@waitron/payments";
import { sumUpConnectedIn } from "./outside-card.js";

export interface TablePaymentDeps {
  paymentsEnabled?: boolean;
  invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>;
}

export async function phonePaymentAvailable(tx: Transaction, deps?: TablePaymentDeps) {
  return (
    !!deps &&
    (await tablePaymentOffered(tx, deps.paymentsEnabled)) &&
    (await deps.invoiceEmailAvailable?.(tx)) === true
  );
}

export async function tablePaymentOffered(tx: Transaction, paymentsEnabled?: boolean) {
  const { doc } = await readPaymentsSettings(tx);
  return doc.phonePayment === true && sumUpConnectedIn(tx, doc.providers, paymentsEnabled);
}
