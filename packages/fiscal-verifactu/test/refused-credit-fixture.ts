import { eq } from "drizzle-orm";
import { recordReissue, recordSale } from "@waitron/core";
import { invoiceSeries, taxpayer, type Transaction } from "@waitron/db";
import type { TrustedClock } from "@waitron/fiscal";
import { deviceOrigin, seriesId, workingOrderId } from "@waitron/shared";
import type { VerifactuBackend } from "../src/backend.js";
import { openFilingCase } from "../src/filing-cases.js";
import { verifactuSubmissions } from "../src/schema/verifactu-submissions.js";
import { verifactuRecords } from "../src/schema/verifactu-records.js";
import type { SeededNode } from "../src/testing/seed.js";
import { saleInput, steadyClock } from "./write-path-fixtures.js";

type Estado = "pendiente" | "rechazado" | "aceptado" | "aceptado_con_errores";

/**
 * A 12.10 receipt sold at `soldAt` and made a full invoice: its credit refused 1112 with its case
 * opened at `caseOpenedAt`, its full invoice left as `invoiceEstado`, and the receipt as
 * `receiptEstado` (untouched when absent). Refusals carry code 1112.
 */
export async function refusedReceiptCredit(
  tx: Transaction,
  params: {
    backend: VerifactuBackend;
    node: SeededNode;
    operatorId: string;
    reissueClock: TrustedClock;
    soldAt: Date;
    caseOpenedAt: Date;
    invoiceEstado: Estado;
    receiptEstado?: "rechazado" | "aceptado";
    /** The bill the receipt stands for. */
    workingOrderId?: string;
  },
) {
  const { backend, node, soldAt } = params;
  const receipt = await recordSale(
    tx,
    backend,
    saleInput({
      nodeId: node.nodeId,
      seriesId: seriesId(node.seriesId),
      ...(params.workingOrderId !== undefined && {
        workingOrderId: workingOrderId(params.workingOrderId),
      }),
      origin: deviceOrigin(node.deviceId),
      operationDescription: "Food and drink",
      locale: "en",
      invoiceLocales: ["en"],
      total: "12.10",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { en: "Coffee" },
          quantity: "2",
          unitPrice: "5.00",
          vatRate: "21.00",
          lineTotal: "10.00",
          lineGross: "12.10",
        },
      ],
      settlement: {
        kind: "immediate",
        tenders: [{ method: "cash", amount: "12.10", tipAmount: "0.00", settledAt: soldAt }],
      },
      clock: { ...steadyClock, now: () => ({ ...steadyClock.now(), instant: soldAt }) },
    }),
  );
  const [fullSeries] = await tx
    .insert(invoiceSeries)
    .values({ nodeId: node.nodeId, code: "F", purpose: "full" })
    .returning({ id: invoiceSeries.id });
  await tx.update(taxpayer).set({ taxpayerDomicile: "8 Tax Street, 28001 Madrid" });
  const { creditSaleId, invoiceSaleId } = await recordReissue(tx, backend, {
    origin: deviceOrigin(node.deviceId),
    nodeId: node.nodeId,
    receiptSaleId: receipt.saleId,
    receiptSeriesId: seriesId(node.seriesId),
    fullSeriesId: seriesId(fullSeries!.id),
    counterparty: { taxId: "B12345674", legalName: "Cliente SL", countryCode: "ES" },
    recipientAddress: "2 Main Street, 28013 Madrid, Spain",
    operatorId: params.operatorId,
    clock: params.reissueClock,
    locale: "en",
    invoiceLocales: ["en"],
    operationDescription: "Food and drink",
  });
  const recordOf = async (id: string) =>
    (await tx.select().from(verifactuRecords).where(eq(verifactuRecords.saleId, id)))[0]!;
  const credit = await recordOf(creditSaleId);
  const invoice = await recordOf(invoiceSaleId);
  const receiptRecord = await recordOf(receipt.saleId);
  const leave = (registroId: string, estado: Estado) =>
    tx
      .update(verifactuSubmissions)
      .set({ estado, codigoError: estado === "rechazado" ? "1112" : null })
      .where(eq(verifactuSubmissions.registroId, registroId));
  await leave(credit.id, "rechazado");
  await openFilingCase(tx, {
    registroId: credit.id,
    cause: "fiscal.registro_rechazado",
    evidence: { codigo: 1112, mensaje: null, csv: null },
    now: params.caseOpenedAt,
  });
  await leave(invoice.id, params.invoiceEstado);
  if (params.receiptEstado !== undefined) await leave(receiptRecord.id, params.receiptEstado);
  return { creditSaleId, invoiceSaleId, credit, invoice, receiptRecord };
}
