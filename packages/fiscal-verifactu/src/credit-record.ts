import type { Transaction } from "@waitron/db";
import type { CreditAdmission, FiscalRecordRef, SaleForFiscalRecord } from "@waitron/fiscal";
import { AppError, compareDecimal, decimal } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";
import { correctionAdmissionFor } from "./correction-admission.js";
import { refuseMalformedOperationDate } from "./operation-date.js";
import "./errors.js";

/**
 * Judges the sale's newest alta version as `correctionAdmissionFor` reads it, admitting only an F2
 * or an R5 by replacement: like a correction, a credit is filed whatever AEAT has answered about
 * the receipt, or not yet answered (owner, 2026-11-29).
 */
export async function creditAdmissionFor(
  tx: Transaction,
  saleId: SaleId,
): Promise<CreditAdmission> {
  const version = await correctionAdmissionFor(tx, saleId);
  if (version.fullInvoice === true) return { eligible: false, reason: "not_simplified" };
  if (!version.eligible) return { eligible: false, reason: version.reason };
  return { eligible: true, original: version.original };
}

/**
 * Files the credit through `recordSale`, the one filing path for a receipt, once the credited
 * receipt is admitted. Refuses a malformed `operationDate` as `recordCorrection` does. Throws a
 * plain `Error` for a credit naming a customer or not negative: the caller builds the credit, so
 * either is a programming error.
 */
export async function recordCredit(
  tx: Transaction,
  sale: SaleForFiscalRecord,
  credit: { creditedSaleId: SaleId; operationDate?: string },
  recordSale: (
    tx: Transaction,
    sale: SaleForFiscalRecord,
    filing: { operationDate?: string },
  ) => Promise<FiscalRecordRef>,
): Promise<FiscalRecordRef> {
  if (sale.counterparty !== null) throw new Error("recordCredit: a credit must name no customer");
  if (compareDecimal(sale.total, decimal("0")) >= 0) {
    throw new Error("recordCredit: a credit's total must be negative");
  }
  refuseMalformedOperationDate(credit.operationDate);
  const admission = await creditAdmissionFor(tx, credit.creditedSaleId);
  if (!admission.eligible) {
    throw new AppError("fiscal.credit_not_admitted", {
      saleId: credit.creditedSaleId,
      reason: admission.reason,
    });
  }
  return recordSale(
    tx,
    sale,
    credit.operationDate === undefined ? {} : { operationDate: credit.operationDate },
  );
}
