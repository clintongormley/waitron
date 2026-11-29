import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { CreditAdmission, FiscalRecordRef, SaleForFiscalRecord } from "@waitron/fiscal";
import { AppError, compareDecimal, decimal } from "@waitron/shared";
import type { NodeId, SaleId } from "@waitron/shared";
import { correctionAdmissionFor } from "./correction-admission.js";
import { currentAltaRefused } from "./refused-current-alta.js";
import { currentSif } from "./registro-sif.js";
import { refuseMalformedOperationDate } from "./operation-date.js";
import { unansweredElsewhere } from "./unanswered-elsewhere.js";
import "./errors.js";

/**
 * Judges the sale's newest alta version as `correctionAdmissionFor` reads it, admitting only an F2
 * or an R5 by replacement, then refuses one AEAT refused that no fix replaced (as `recordVoid`
 * does), then one another installation filed that AEAT has not answered. A version waiting in
 * this installation's own queue is admitted.
 */
export async function creditAdmissionFor(
  tx: Transaction,
  saleId: SaleId,
  issuingNodeId: NodeId,
): Promise<CreditAdmission> {
  const version = await correctionAdmissionFor(tx, saleId);
  if (version.fullInvoice === true) return { eligible: false, reason: "not_simplified" };
  if (!version.eligible) return { eligible: false, reason: version.reason };

  const { rows: refused } = await tx.execute(sql`
    select 1 from verifactu_records credited indexed by verifactu_records_sale_idx
    where credited.sale_id = ${saleId} and credited.tipo_registro = 'alta'
      and credited.corrects_registro_id is null
      and ${currentAltaRefused({
        idEmisorFactura: sql`credited.id_emisor_factura`,
        numSerieFactura: sql`credited.num_serie_factura`,
        fechaExpedicionFactura: sql`credited.fecha_expedicion_factura`,
      })}
    limit 1
  `);
  if (refused.length > 0) return { eligible: false, reason: "original_refused" };

  const sif = await currentSif(tx, issuingNodeId);
  if (await unansweredElsewhere(tx, saleId, sif.id)) {
    return { eligible: false, reason: "original_unanswered" };
  }
  return { eligible: true, original: version.original };
}

/**
 * Files the credit through `recordSale`, the one filing path for a receipt, once the credited
 * receipt is admitted. Refuses a malformed `operationDate` as `recordCorrection` does. Throws a plain `Error` for a credit naming a customer or not negative: the
 * caller builds the credit, so either is a programming error.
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
  const admission = await creditAdmissionFor(tx, credit.creditedSaleId, sale.nodeId);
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
