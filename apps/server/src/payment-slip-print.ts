import "./errors.js";
import { and, eq } from "drizzle-orm";
import {
  isTipUsed,
  receivedBeforeTip,
  billPayments,
  BUSINESS_DAY_SETTINGS,
  decodeSettingsRow,
  workingOrders,
  printJobs,
  settings,
  taxpayer,
  sales,
  type Transaction,
} from "@waitron/db";
import { cardReaders, payments } from "@waitron/payments";
import { AppError, centsToDecimal, subtractDecimal, timeZoneOffsetMinutes } from "@waitron/shared";
import { enqueuePrintJob } from "@waitron/printing";
import { readReceiptLanguage } from "@waitron/menu";
import { cashChange } from "./bill-allocation.js";
import { cardDetailsOf } from "./card-details.js";
import type { PrintJobDocument } from "./print-job-document.js";
import { formatPaymentSlip } from "./payment-slip.js";
import { readReceiptOrder } from "./receipt-order.js";
import { resolvePaymentSlipPrinter, type DevicePrinter } from "./receipt-print.js";
import type { OriginConfig } from "./trading-context.js";
import { knownZone } from "./venue-time-zone.js";

async function orderSlipLocale(tx: Transaction, workingOrderId: string): Promise<string> {
  // `sales_working_order_id_key` allows one sale per order; correctives carry no order id.
  const [sale] = await tx
    .select({ locale: sales.locale })
    .from(sales)
    .where(eq(sales.workingOrderId, workingOrderId));
  if (sale !== undefined) return sale.locale;
  const [order] = await tx
    .select({ locale: workingOrders.receiptLocale })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  return order?.locale ?? (await readReceiptLanguage(tx)).locale;
}

export async function printReceivedPaymentSlip(
  tx: Transaction,
  cfg: OriginConfig,
  orderId: string,
  paymentId: string,
): Promise<{ slip: "queued" | "reader" }> {
  const [payment] = await tx
    .select()
    .from(billPayments)
    .where(
      and(
        eq(billPayments.workingOrderId, orderId),
        eq(billPayments.id, paymentId),
        eq(billPayments.state, "received"),
      ),
    );
  // A booking payment taken off the bill and a tip used for it moved no money, so no slip prints.
  if (
    payment?.receivedAt == null ||
    payment.bookingId !== null ||
    (payment.method !== "cash" && payment.method !== "card") ||
    isTipUsed(payment)
  )
    throw new AppError("bill.payment_not_found", { paymentId });
  const [existing] = await tx
    .select({ id: printJobs.id })
    .from(printJobs)
    .where(eq(printJobs.id, payment.id));
  if (existing !== undefined) return { slip: "queued" };

  const [provided] = await tx.select().from(payments).where(eq(payments.billPaymentId, paymentId));
  if (provided?.readerId != null) {
    const [reader] = await tx
      .select({ ownSlip: cardReaders.printsOwnSlipAutomatically })
      .from(cardReaders)
      .where(eq(cardReaders.id, provided.readerId));
    if (reader?.ownSlip === true) return { slip: "reader" };
  }
  const printer = await resolvePaymentSlipPrinter(tx, cfg.origin);
  if (printer === undefined) throw new AppError("receipt.no_printer", {});
  const readerPayment = provided !== undefined && provided.provider !== "manual";
  await enqueueSlips(
    tx,
    printer,
    orderId,
    [
      {
        ...(readerPayment ? {} : { method: payment.method }),
        charged: receivedBeforeTip(payment) + payment.tip,
        tip: payment.tip,
        tendered: payment.tendered,
        paidAt: readerPayment ? (provided.settledAt ?? payment.receivedAt) : payment.receivedAt,
        reference: readerPayment ? null : provided?.externalRef,
        machine: readerPayment ? null : provided?.externalMachine,
        scheme: provided?.cardScheme ?? null,
        last4: provided?.cardLast4 ?? null,
        entryMode: provided?.cardEntryMode ?? null,
        authCode: provided?.cardAuthCode ?? null,
      },
    ],
    await orderSlipLocale(tx, orderId),
    payment.id,
  );
  return { slip: "queued" };
}

async function enqueueSlips(
  tx: Transaction,
  printer: DevicePrinter,
  workingOrderId: string,
  cards: readonly {
    /** Absent for a reader card's slip. */
    method?: "cash" | "card";
    reference?: string | null;
    machine?: string | null;
    charged: number;
    /** The cash handed over, in cents; null for a card. */
    tendered: number | null;
    paidAt: string;
    tip: number;
    scheme: string | null;
    last4: string | null;
    entryMode: string | null;
    authCode: string | null;
  }[],
  locale: string,
  jobId?: string,
): Promise<void> {
  const [header] = await tx
    .select({
      issuer: { venueName: taxpayer.legalName, nif: taxpayer.taxId },
      businessDay: { version: settings.version, revision: settings.revision, doc: settings.doc },
    })
    .from(taxpayer)
    .leftJoin(settings, eq(settings.module, BUSINESS_DAY_SETTINGS.module))
    .where(eq(taxpayer.id, 1));
  if (header === undefined) throw new Error("Cannot build a payment slip without the taxpayer");
  const { doc } = decodeSettingsRow(header.businessDay ?? undefined, BUSINESS_DAY_SETTINGS);
  const timeZone = knownZone(doc.timeZone);
  const order = await readReceiptOrder(tx, workingOrderId);
  for (const payment of cards) {
    const charged = centsToDecimal(payment.charged);
    const tip = centsToDecimal(payment.tip);
    const input = {
      issuer: header.issuer,
      ...order,
      paidAt: payment.paidAt,
      offsetMinutes: timeZoneOffsetMinutes(timeZone, new Date(payment.paidAt)),
      amount: subtractDecimal(charged, tip),
      charged,
      tip,
      cash:
        payment.tendered === null
          ? null
          : {
              tendered: centsToDecimal(payment.tendered),
              change: cashChange(payment.tendered, payment.charged - payment.tip, payment.tip),
            },
      ...(payment.method === undefined ? {} : { method: payment.method }),
      reference: payment.reference ?? null,
      machine: payment.machine ?? null,
      card: cardDetailsOf(payment),
      invoiceLocale: locale,
    };
    const reprintDocument: PrintJobDocument = { version: 1, builder: "payment_slip", input };
    const payload = formatPaymentSlip({ ...input, printer });
    await enqueuePrintJob(tx, printer.id, payload, "payment_slip", { id: jobId, reprintDocument });
  }
}
