import {
  correctionTargetFor,
  customerOfVersion,
  latestVersionOf,
  requireCustomerCorrectable,
  sameStoredCustomer,
  storedCounterparty,
  type StoredCustomer,
} from "@waitron/core";
import type { InvoiceCorrectionCustomer, Transaction } from "@waitron/db";
import type { Counterparty } from "@waitron/fiscal";
import { AppError, decimalToCents } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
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

/**
 * The refusals of a corrected `customer` riding on a give-back that files a correction of `cents`
 * off the full invoice `saleId`, checked before any money moves: those of core's
 * `requireCustomerCorrectable` (another customer is `sale.customer_different`), and
 * `give_back.customer_leaves_nothing` when the correction leaves the invoice at zero, so it would
 * file by differences, naming the customer as they were.
 */
export async function checkGiveBackCustomer(
  tx: Transaction,
  saleId: SaleId,
  cents: number,
  customer?: InvoiceRecipient,
): Promise<StoredCustomer> {
  const { figures, latest } = await requireCustomerCorrectable(
    tx,
    await correctionTargetFor(tx, saleId),
    customer === undefined ? undefined : counterpartyOf(customer),
  );
  if (decimalToCents(figures.total) <= cents)
    throw new AppError("give_back.customer_leaves_nothing", { saleId });
  return latest;
}

/** The latest version's customer when a give-back's correction of `cents` off `saleId` may carry
 * a corrected one, else null. */
export async function customerFixOffer(
  tx: Transaction,
  saleId: SaleId,
  cents: number,
): Promise<InvoiceRecipient | null> {
  try {
    return storedInvoiceRecipient(await checkGiveBackCustomer(tx, saleId, cents));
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

/** The stored corrected customer as core's `recordCorrection` takes it. */
export function correctedCustomerInput(customer: InvoiceCorrectionCustomer): {
  counterparty: Counterparty;
  recipientAddress: string;
} {
  return {
    counterparty: counterpartyOf(customer),
    recipientAddress: customer.address,
  };
}
