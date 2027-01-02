import { readRefundWithSale } from "./tender-refund-sends.js";
import { and, eq } from "drizzle-orm";
import {
  billPayments,
  invoiceSeries,
  isTipUsed,
  printJobs,
  readTaxpayer,
  sales,
  tenders,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { findPaymentByBillPayment, payments } from "@waitron/payments";
import { readReceiptLanguage } from "@waitron/menu";
import type { FiscalBackend } from "@waitron/fiscal";
import { formatInvoiceNumber, latestVersionOf, replacementOrSelf } from "@waitron/core";
import { AppError, addDecimal, decimal, saleId as brandSaleId } from "@waitron/shared";
import { esc, labelAmountLines, prepareText, wrapText, type EscSetting } from "@waitron/printing";
import { receiptLabelsFor } from "@waitron/country-packs";
import { slipIssuerLines } from "./payment-slip.js";
import { receiptDateTime } from "./receipt-dates.js";
import { readReceiptIssuer } from "./receipt-issuer.js";
import { formatMoney } from "./receipt-money.js";
import { toRefundView } from "./bill-balance.js";
import { toTenderRefundView } from "./tender-refunds.js";
import type { TenderMethod } from "./find-bill-types.js";
import type { TenderRefundAcknowledgment } from "./tender-refund-types.js";
import type { TillSaleResult } from "./till-sale.js";
import "./errors.js";

export async function readTenderRefundAcknowledgment(
  backend: FiscalBackend,
  tx: Transaction,
  refundId: string,
  checkAccess: (parent: string | { workingOrderId: string }) => Promise<unknown>,
): Promise<{ acknowledgment: TenderRefundAcknowledgment; locale: string }> {
  const row = await readRefundWithSale(tx, refundId);
  if (isTipUsed(row)) throw new AppError("tender.refund_not_found", { refundId });
  const methodFor = (
    paidBy: TenderMethod | "booking_advance" | "outside_waitron",
    bookingId: string | null,
  ) =>
    bookingId !== null ||
    paidBy === "other" ||
    paidBy === "booking_advance" ||
    paidBy === "outside_waitron"
      ? null
      : row.method === "outside_waitron"
        ? paidBy
        : row.method;
  const hasPrint = async () => {
    const [job] = await tx
      .select({ id: printJobs.id })
      .from(printJobs)
      .where(eq(printJobs.tenderRefundId, refundId))
      .limit(1);
    return job !== undefined;
  };
  if (row.billPaymentId !== null && row.saleId === null) {
    const [bill] = await tx
      .select({
        workingOrderId: billPayments.workingOrderId,
        paidBy: billPayments.method,
        bookingId: billPayments.bookingId,
        locale: workingOrders.receiptLocale,
      })
      .from(billPayments)
      .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
      .where(eq(billPayments.id, row.billPaymentId));
    if (bill === undefined) throw new AppError("tender.refund_not_found", { refundId });
    await checkAccess({ workingOrderId: bill.workingOrderId });
    if (row.state !== "completed")
      throw new AppError("tender.refund_unavailable", { tenderId: row.billPaymentId });
    const taxpayer = await readTaxpayer(tx);
    if (taxpayer === null) throw new AppError("tender.refund_not_found", { refundId });
    const method = methodFor(bill.paidBy, bill.bookingId);
    const card =
      method === "card" ? await findPaymentByBillPayment(tx, row.billPaymentId) : undefined;
    const { id, paymentId, state, appliedAmount, tipAmount, createdAt, completedAt } =
      toRefundView(row);
    return {
      locale: bill.locale ?? (await readReceiptLanguage(tx)).locale,
      acknowledgment: {
        parent: "bill",
        workingOrderId: bill.workingOrderId,
        paymentReference: paymentId,
        refund: { id, paymentId, state, appliedAmount, tipAmount, createdAt, completedAt },
        issuer: { venueName: taxpayer.legalName, nif: taxpayer.taxId },
        method,
        customerName: null,
        last4: card?.cardLast4 ?? null,
        printQueued: await hasPrint(),
      },
    };
  }
  if (row.saleId === null || row.tenderId === null)
    throw new AppError("tender.refund_not_found", { refundId });
  await checkAccess(row.saleId);
  if (row.state !== "completed")
    throw new AppError("tender.refund_unavailable", { tenderId: row.tenderId });
  const [sale] = await tx
    .select({ sale: sales, code: invoiceSeries.code })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(eq(sales.id, row.saleId));
  const filed: Pick<Partial<TillSaleResult>, "issuer"> = await readReceiptIssuer(
    backend,
    tx,
    brandSaleId(row.saleId),
  );
  const taxpayer = filed.issuer === undefined ? await readTaxpayer(tx) : null;
  const issuer =
    filed.issuer ??
    (taxpayer === null
      ? undefined
      : {
          venueName: taxpayer.legalName,
          nif: taxpayer.taxId,
          ...(sale!.sale.taxpayerDomicile === null
            ? {}
            : { domicile: sale!.sale.taxpayerDomicile }),
        });
  if (issuer === undefined) throw new AppError("sale.not_found", { saleId: row.saleId });
  // A correction of the customer's details restates the sale, or its replacement: the latest
  // version names them. Not `correctionTargetFor`, which would name a reissued receipt's full
  // invoice's customer under the receipt's number.
  const corrected = await replacementOrSelf(tx, brandSaleId(row.saleId));
  const [latest] = await tx
    .select({ customerName: sales.counterpartyLegalName })
    .from(sales)
    .where(eq(sales.id, await latestVersionOf(tx, corrected)));
  const [paid] =
    row.billPaymentId !== null
      ? await tx
          .select({
            method: billPayments.method,
            billPaymentId: billPayments.id,
            bookingId: billPayments.bookingId,
          })
          .from(billPayments)
          .where(eq(billPayments.id, row.billPaymentId))
      : await tx
          .select({
            method: tenders.method,
            billPaymentId: tenders.billPaymentId,
            bookingId: billPayments.bookingId,
          })
          .from(tenders)
          .leftJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
          .where(eq(tenders.id, row.tenderId));
  const outsideCard =
    row.method === "outside_waitron" && paid!.billPaymentId !== null
      ? await findPaymentByBillPayment(tx, paid!.billPaymentId)
      : undefined;
  const card =
    row.provider === null || row.providerPaymentRef === null
      ? []
      : await tx
          .select({ last4: payments.cardLast4 })
          .from(payments)
          .where(
            and(
              eq(payments.provider, row.provider),
              eq(payments.paymentRef, row.providerPaymentRef),
            ),
          );
  return {
    locale: sale!.sale.locale,
    acknowledgment: {
      parent: "sale",
      refund: toTenderRefundView(row),
      invoiceNumber: formatInvoiceNumber(sale!.code, sale!.sale.invoiceNumber),
      issuer,
      customerName: latest!.customerName,
      method: methodFor(paid!.method, paid!.bookingId),
      last4: card[0]?.last4 ?? outsideCard?.cardLast4 ?? null,
      printQueued: await hasPrint(),
    },
  };
}

export function formatTenderRefundAcknowledgment(
  acknowledgment: TenderRefundAcknowledgment,
  language: string,
  printer: EscSetting,
): Uint8Array {
  const labels = receiptLabelsFor(language.startsWith("en") ? "en-GB" : language);
  const headingLocales: Readonly<Record<string, string>> = {
    es: "es-ES",
    ca: "ca-ES",
    gl: "gl-ES",
    eu: "eu-ES",
  };
  const heading = receiptLabelsFor(headingLocales[language.split("-")[0]!] ?? "en-GB");
  const b = esc(printer).init();
  const { columns, widthDots } = b.grid;
  b.printArea(widthDots);
  const text = (value: string) => {
    for (const line of wrapText(prepareText(value), columns)) b.line(line);
  };
  const row = (caption: string, value: string) => {
    for (const line of labelAmountLines(prepareText(caption), prepareText(value), columns))
      b.line(line);
  };
  text(heading.refundHeading);
  if (acknowledgment.parent === "sale") text(heading.refundNotice);
  for (const line of slipIssuerLines(acknowledgment.issuer, labels.nif, printer)) text(line);
  if (acknowledgment.issuer.domicile !== undefined) text(acknowledgment.issuer.domicile);
  if (acknowledgment.parent === "sale") row(labels.refundReference, acknowledgment.invoiceNumber);
  else text(`${labels.reference} ${acknowledgment.paymentReference}`);
  text(acknowledgment.refund.id);
  if (acknowledgment.customerName !== null) row(labels.customer, acknowledgment.customerName);
  text(`${receiptDateTime(acknowledgment.refund.completedAt!, language, 0)} UTC`);
  if (acknowledgment.method !== null)
    text(
      acknowledgment.method === "cash"
        ? labels.cash
        : `${labels.card}${acknowledgment.last4 === null ? "" : ` **** ${acknowledgment.last4}`}`,
    );
  row(labels.refundAmount, formatMoney(acknowledgment.refund.appliedAmount, language));
  row(labels.refundTip, formatMoney(acknowledgment.refund.tipAmount, language));
  row(
    labels.refundTotal,
    formatMoney(
      addDecimal(
        decimal(acknowledgment.refund.appliedAmount),
        decimal(acknowledgment.refund.tipAmount),
      ),
      language,
    ),
  );
  return b.feedAndCut().bytes();
}
