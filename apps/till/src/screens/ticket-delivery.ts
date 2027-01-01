import type { TillApi } from "../api/client.js";
import {
  a4HoldCodes,
  type InvoiceDeliveryAttempt,
  type InvoiceDeliveryStatus,
  type OriginalReceiptPrint,
} from "../api/invoice-delivery-api.js";
import type { TillSaleResult } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { fill, t } from "../i18n/t.js";
import { officePrinterHoldText } from "../i18n/staff-notices.js";

export const DELIVERY_REREAD_MS = 5_000;

/** Whether the original's latest attempt was an email that failed or ended unknown. Not read from the
 * resend offer, which the server withholds after `mail.address_refused`. */
export function originalEmailEnded(status: InvoiceDeliveryStatus | null | undefined): boolean {
  const current = status?.current;
  return (
    status?.originalCompleted === false &&
    current?.medium === "email" &&
    (current.status === "failed" || current.status === "unknown")
  );
}

// The server's `owesOriginal` (apps/server/src/owed-receipts.ts) prints nothing at close beside
// any original attempt that may have arrived. Asked to, it prints a `full` invoice's original after
// an email of unknown outcome.
export const originalMayHaveArrived = (
  status: InvoiceDeliveryStatus | null | undefined,
  full = false,
): boolean =>
  status?.history.some(
    ({ designation, medium, status: ended }) =>
      designation === "original" &&
      ended !== "failed" &&
      !(full && medium === "email" && ended === "unknown"),
  ) === true;

/** How a correction not yet sent stands: `status` can be the earlier receipt's, so only whether the
 * box can email is kept. */
export const unsentDelivery = (status: InvoiceDeliveryStatus): InvoiceDeliveryStatus => {
  const email = status.actions.email && { designation: "original" as const };
  return {
    ...{ current: null, originalCompleted: false, originalPrinterId: null, history: [] },
    actions: { print: null, retryOriginal: null, receiptInstead: null, email },
  };
};

export function invoiceDeliveryRefusalOf(error: unknown) {
  const { code, field } = (error ?? {}) as { code?: unknown; field?: unknown };
  return typeof code !== "string" ? {} : typeof field === "string" ? { code, field } : { code };
}

/** The till's copy of `deliversAsFullInvoice` in `@waitron/orders-sales`: an F1, R1 or R4. */
export function deliversAsFullInvoice(result: Pick<TillSaleResult, "invoiceType"> | undefined) {
  return result?.invoiceType === "F1" || isCorrectiveFullInvoice(result);
}

/** A corrective invoice that names a customer: an R1 or an R4. */
export function isCorrectiveFullInvoice(result: Pick<TillSaleResult, "invoiceType"> | undefined) {
  return result?.invoiceType === "R1" || result?.invoiceType === "R4";
}

/** Whether the ticket is the full invoice that stands for the sale: an F1, or an R4 replacing one;
 * a restatement, though also marked `inFull`, is not. */
export function standsAsFullInvoice(
  result: Pick<TillSaleResult, "invoiceType" | "corrects"> | undefined,
) {
  return (
    result?.invoiceType === "F1" ||
    (result?.invoiceType === "R4" && result.corrects?.replacement === true)
  );
}

interface TicketOriginal {
  historical?: boolean;
  result: Pick<TillSaleResult, "invoiceType"> | undefined;
  originalReceiptPrint?: OriginalReceiptPrint;
  deliveries?: InvoiceDeliveryStatus | null;
}

/** Whether an original email of the ticket may have arrived, so that the box prints only a copy. A
 * full invoice still prints its original after one, so it never counts there. */
export function receiptEmailUnknown({ result, deliveries }: TicketOriginal): boolean {
  return (
    !deliversAsFullInvoice(result) &&
    deliveries?.history.some(
      ({ medium, designation, status }) =>
        medium === "email" && designation === "original" && status === "unknown",
    ) === true
  );
}

/** Whether the original's print failed and the box refuses to resend it, as another delivery took
 * its place. Only an A4 or email one under way replaces the receipt's own failure line. */
export function failedPrintSuperseded(ticket: TicketOriginal): boolean {
  if (ticket.originalReceiptPrint?.status !== "failed") return false;
  const attempt = ticket.deliveries?.current;
  return (
    ticket.deliveries?.originalCompleted === true ||
    receiptEmailUnknown(ticket) ||
    (attempt != null &&
      attempt.medium !== "receipt" &&
      (attempt.status === "queued" || attempt.status === "sending"))
  );
}

/** Whether a full invoice's original has printed: the printer accepted it. */
export function invoicePrinted({ result, originalReceiptPrint }: TicketOriginal): boolean {
  return deliversAsFullInvoice(result) && originalReceiptPrint?.status === "done";
}

/** Whether the original has gone out since its latest attempt failed or ended unknown, so that
 * neither is said any more. A full invoice still says so of a page an office printer holds, which
 * may come out as a second original. */
export function receiptWentOutSince(ticket: TicketOriginal): boolean {
  const current = ticket.deliveries?.current;
  return (
    (deliversAsFullInvoice(ticket.result)
      ? invoicePrinted(ticket) && !(current?.status === "unknown" && current.printerHold !== null)
      : ticket.deliveries?.originalCompleted === true) &&
    current?.designation === "original" &&
    (current.status === "failed" || current.status === "unknown")
  );
}

/** Whether Bills says itself that a receipt went nowhere. A failed print has its own words. */
export function receiptUndelivered(ticket: TicketOriginal): boolean {
  return (
    ticket.historical === true &&
    ticket.deliveries?.undelivered === true &&
    ticket.originalReceiptPrint?.status !== "failed"
  );
}

export type TicketDeliveryTarget = { id: string; transaction: boolean };

export function ticketDeliveryTarget(
  historical:
    { kind: "invoice"; saleId: string; workingOrderId: string | null } | { kind: "refund" } | null,
  result: TillSaleResult | undefined,
  orderId: string | undefined,
): TicketDeliveryTarget | undefined {
  if (result?.earlierVersion) return undefined; // The bill's delivery is its later version's.
  if (
    historical?.kind === "invoice" &&
    historical.workingOrderId === null &&
    (deliversAsFullInvoice(result) || result?.deliveryTracked)
  )
    return { id: historical.saleId, transaction: true };
  return orderId === undefined ? undefined : { id: orderId, transaction: false };
}

export function readTicketReceiptPrint(api: TillApi, { id, transaction }: TicketDeliveryTarget) {
  return transaction ? api.getTransactionReceiptPrint(id) : api.getReceiptPrintStatus(id);
}

export function readTicketInvoiceDelivery(
  api: TillApi,
  { id, transaction }: TicketDeliveryTarget,
  fullInvoice: boolean,
) {
  if (transaction) return api.getTransactionDeliveries(id);
  return fullInvoice ? api.getInvoiceDeliveries(id) : api.getReceiptEmailDeliveries(id);
}

export function emailTicketInvoice(
  api: TillApi,
  { id, transaction }: TicketDeliveryTarget,
  recipient: string,
  requestKey: string,
) {
  return transaction
    ? api.emailTransactionInvoice(id, recipient, requestKey)
    : api.requestEmailDelivery(id, recipient, requestKey);
}

export function retryTicketEmail(
  api: TillApi,
  { id, transaction }: TicketDeliveryTarget,
  deliveryId: string,
  requestKey: string,
) {
  return transaction
    ? api.retryTransactionEmail(id, deliveryId, requestKey)
    : api.retryEmailDelivery(id, deliveryId, requestKey);
}

export function invoicePrintDestination(
  status: InvoiceDeliveryStatus | null | undefined,
  preferSavedA4: boolean,
  chosenPrinterId?: string,
) {
  const printer =
    (preferSavedA4 ? status?.actions.retryA4 : undefined) ?? status?.actions.print?.printers[0];
  return chosenPrinterId === undefined || printer?.id === chosenPrinterId ? printer : undefined;
}

/** Whether any delivery is queued or sending. */
export function deliveryUnderWay(delivery: InvoiceDeliveryStatus | null | undefined): boolean {
  const attempts = [delivery?.current, ...(delivery?.history ?? [])];
  return attempts.some((each) => each?.status === "queued" || each?.status === "sending");
}

export function shouldRereadDelivery(
  delivery: InvoiceDeliveryStatus | null | undefined,
  fullInvoice: boolean,
  live: boolean | undefined,
  stale: boolean,
): boolean {
  if (deliveryUnderWay(delivery)) return true;
  const status = delivery?.current?.status;
  return fullInvoice && (status === "unknown" || stale || (!live && !delivery?.originalCompleted));
}

/** A receipt attempt is worded by the original's print status. */
export function deliveryWords(
  attempt: InvoiceDeliveryAttempt,
  mayHaveArrived: boolean,
  autoRefresh = false,
  receipt = false,
): string | undefined {
  if (receipt && attempt.medium === "email") {
    if (attempt.status === "sent") return t("paid.receipt_emailed");
    if (attempt.status === "sending" || attempt.status === "queued")
      return t("paid.receipt_sending");
  }
  if (attempt.medium === "receipt") return undefined;
  const hold = attempt.printerHold;
  if (
    attempt.printerName !== undefined &&
    hold !== null &&
    (attempt.status === "queued" || attempt.status === "sending")
  )
    return officePrinterHoldText(attempt.printerName, hold);
  switch (attempt.status) {
    case "queued":
      return t(
        attempt.medium === "a4" ? "invoice.delivery_waiting_office" : "invoice.delivery_sending",
      );
    case "sending":
      if (hold === null) return t("invoice.delivery_sending");
      // A code this till has no words for must not leave `{reason}` on screen.
      return (a4HoldCodes as readonly string[]).includes(hold)
        ? t("invoice.delivery_held").replace("{reason}", () =>
            t(`invoice.delivery_hold_${hold}` as StringKey),
          )
        : t("invoice.delivery_held_no_reason");
    case "sent":
      return t(
        attempt.medium === "a4" ? "invoice.delivery_sent_a4" : "invoice.delivery_sent_email",
      );
    case "failed":
      return t(mayHaveArrived ? "invoice.delivery_unknown" : "invoice.delivery_failed");
    case "unknown":
      if (hold !== null) return t("invoice.delivery_unknown_held");
      if (!autoRefresh || attempt.medium !== "a4") return t("invoice.delivery_unknown");
      return attempt.failureCode === "timeout" && attempt.printerName !== undefined
        ? fill(t("invoice.a4_stopped_answering"), { printer: attempt.printerName })
        : t("invoice.a4_check_paper");
  }
}

/** What a ticket's delivery section says of the latest attempt. */
export function ticketDeliveryWords(
  ticket: TicketOriginal,
  mayHaveArrived: boolean,
  autoRefresh: boolean,
): string | undefined {
  const current = ticket.deliveries?.current;
  const receipt = !deliversAsFullInvoice(ticket.result);
  const words =
    current && !receiptWentOutSince(ticket)
      ? deliveryWords(current, mayHaveArrived, autoRefresh, receipt)
      : undefined;
  if (words !== undefined || !receiptUndelivered(ticket)) return words;
  return t(mayHaveArrived ? "invoice.delivery_unknown" : "invoice.delivery_failed");
}
