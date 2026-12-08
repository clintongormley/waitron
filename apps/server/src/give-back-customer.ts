import {
  correctionRestates,
  correctionTargetFor,
  previewCorrectionAmounts,
  requireCustomerCorrectable,
  sameStoredCustomer,
  storedCustomerOf,
  type CorrectionSelection,
  type StoredCustomer,
} from "@waitron/core";
import type { InvoiceCorrectionCustomer, Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import type { NodeId, SaleId } from "@waitron/shared";
import { correctionChangeOf, type CorrectionChange } from "./correction-change.js";
import { withBackOut } from "./correction-payments.js";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import { storedInvoiceRecipient, type InvoiceRecipient } from "./invoice-selection.js";
import "./errors.js";

/** A corrected customer a give-back carries, and the customer its preview showed. */
export interface GiveBackCustomer {
  customer: InvoiceRecipient;
  shown: InvoiceRecipient;
}

const storedOf = (recipient: InvoiceRecipient): StoredCustomer =>
  storedCustomerOf(recipient, recipient.address);

/** The change a correction of `selection` off `saleId`, opened now, files once all its money is
 * back: what Open previews. */
export async function plannedCorrectionChange(
  tx: Transaction,
  backend: FiscalBackend,
  nodeId: NodeId,
  saleId: SaleId,
  selection: CorrectionSelection,
): Promise<CorrectionChange> {
  return correctionChangeOf(
    await previewCorrectionAmounts(
      tx,
      backend,
      saleId,
      nodeId,
      await withBackOut(tx, saleId, selection, []),
      AS_ADMITTED,
    ),
  );
}

/**
 * The refusals of a corrected customer (`asked`) riding on a give-back whose correction files
 * `change` off the full invoice `saleId`, checked before any money moves: those of core's
 * `requireCustomerCorrectable` (another customer is `sale.customer_different`);
 * `give_back.customer_changed` when the latest version no longer names exactly the customer the preview
 * showed; and `give_back.customer_not_correctable` when core would file `change` by differences
 * (`correctionRestates`), which names the customer as they were. Answers the latest version's
 * customer.
 */
export async function checkGiveBackCustomer(
  tx: Transaction,
  saleId: SaleId,
  change: CorrectionChange,
  asked?: GiveBackCustomer,
): Promise<StoredCustomer> {
  const { latest } = await requireCustomerCorrectable(
    tx,
    await correctionTargetFor(tx, saleId),
    asked?.customer,
  );
  if (asked !== undefined && !sameStoredCustomer(storedOf(asked.shown), latest))
    throw new AppError("give_back.customer_changed", { saleId });
  if (!(await correctionRestates(tx, { correctsSaleId: saleId, ...change })))
    throw new AppError("give_back.customer_not_correctable", { saleId });
  return latest;
}

/** The latest version's customer when a give-back whose correction files `change` off `saleId`
 * may carry a corrected one, else null. */
export async function customerFixOffer(
  tx: Transaction,
  saleId: SaleId,
  change: () => Promise<CorrectionChange>,
): Promise<InvoiceRecipient | null> {
  try {
    return storedInvoiceRecipient(await checkGiveBackCustomer(tx, saleId, await change()));
  } catch (error) {
    if (error instanceof AppError) return null;
    throw error;
  }
}

/** Whether a resend naming `given` asks for the customer a correction stores, `stored`, exactly as
 * its first press sent them. */
export function sameGiveBackCustomer(
  stored: InvoiceCorrectionCustomer | null,
  given: InvoiceRecipient | undefined,
): boolean {
  if (stored === null || given === undefined) return stored === null && given === undefined;
  return sameStoredCustomer(storedOf(stored as InvoiceRecipient), storedOf(given));
}
