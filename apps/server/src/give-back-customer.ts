import {
  correctionRestates,
  correctionTargetFor,
  customerOfVersion,
  latestVersionOf,
  previewCorrectionAmounts,
  requireCustomerCorrectable,
  sameStoredCustomer,
  storedCounterparty,
  type CorrectionSelection,
  type RecordCorrectionInput,
  type StoredCustomer,
} from "@waitron/core";
import type { InvoiceCorrectionCustomer, Transaction } from "@waitron/db";
import type { Counterparty, FiscalBackend } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import type { NodeId, SaleId } from "@waitron/shared";
import { correctionChangeOf } from "./correction-change.js";
import { withBackOut } from "./correction-payments.js";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import { storedInvoiceRecipient, type InvoiceRecipient } from "./invoice-selection.js";
import "./errors.js";

function storedOf(customer: InvoiceCorrectionCustomer): StoredCustomer {
  return {
    counterpartyTaxId: customer.taxId,
    counterpartyLegalName: customer.legalName,
    counterpartyCountryCode: customer.countryCode,
    counterpartyIdentifierType: customer.identifierType ?? null,
    counterpartyIdentifierCountryCode: customer.identifierCountryCode ?? null,
    counterpartyAddress: customer.address,
  };
}

const counterpartyOf = (customer: InvoiceCorrectionCustomer): Counterparty =>
  storedCounterparty(storedOf(customer))!;

const latestCustomerOf = async (tx: Transaction, saleId: string) =>
  customerOfVersion(tx, await latestVersionOf(tx, await correctionTargetFor(tx, saleId as SaleId)));

/** What a correction hands core's `recordCorrection` as its change. */
export type CorrectionChange = Pick<
  RecordCorrectionInput,
  "total" | "lines" | "partialVatBreakdown"
>;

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
 * The refusals of a corrected `customer` riding on a give-back whose correction files `change` off
 * the full invoice `saleId`, checked before any money moves: those of core's
 * `requireCustomerCorrectable` (another customer is `sale.customer_different`), and
 * `give_back.customer_not_correctable` when core would file `change` by differences
 * (`correctionRestates`), which names the customer as they were.
 */
export async function checkGiveBackCustomer(
  tx: Transaction,
  saleId: SaleId,
  change: CorrectionChange,
  customer?: InvoiceRecipient,
): Promise<StoredCustomer> {
  const { latest } = await requireCustomerCorrectable(
    tx,
    await correctionTargetFor(tx, saleId),
    customer === undefined ? undefined : counterpartyOf(customer),
  );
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

/** What a correction opened on `saleId` stores of `customer`: null when the invoice's latest
 * version already names them exactly, address included. */
export async function storedGiveBackCustomer(
  tx: Transaction,
  saleId: string,
  customer: InvoiceRecipient | undefined,
): Promise<InvoiceRecipient | null> {
  if (customer === undefined) return null;
  return sameStoredCustomer(storedOf(customer), await latestCustomerOf(tx, saleId))
    ? null
    : customer;
}

/** Whether a resend naming `given` asks for what the correction `row` stores: a row storing none
 * names the customer its corrective names, or before it is filed the latest version's. */
export async function sameGiveBackCustomer(
  tx: Transaction,
  row: {
    originalSaleId: string;
    customer: InvoiceCorrectionCustomer | null;
    correctiveSaleId: string | null;
  },
  given: InvoiceRecipient | undefined,
): Promise<boolean> {
  if (given === undefined) return row.customer === null;
  const named =
    row.customer !== null
      ? storedOf(row.customer)
      : row.correctiveSaleId !== null
        ? await customerOfVersion(tx, row.correctiveSaleId as SaleId)
        : await latestCustomerOf(tx, row.originalSaleId);
  return sameStoredCustomer(storedOf(given), named);
}

/**
 * The stored corrected `customer` as core's `recordCorrection` takes it for `change` off
 * `saleId`: none when core would file `change` by differences (`correctionRestates`), as when the
 * money back is not what was planned, so the corrective files the money naming the latest
 * version's customer rather than being refused for good.
 */
export async function filedCustomerInput(
  tx: Transaction,
  saleId: SaleId,
  change: CorrectionChange,
  customer: InvoiceCorrectionCustomer | null,
): Promise<{ counterparty?: Counterparty; recipientAddress?: string }> {
  if (customer === null || !(await correctionRestates(tx, { correctsSaleId: saleId, ...change })))
    return {};
  return { counterparty: counterpartyOf(customer), recipientAddress: customer.address };
}
