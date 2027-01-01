import { CustomerChangeApi } from "./customer-change-api.js";
import type { TillSaleResult, TransactionReceipt } from "./payments-api.js";
import type { TillRequest, ReadOptions } from "./till-request.js";

/** The receipt printer chosen for a full invoice, gone, and the one the invoice went to instead. */
export type InvoiceFallback = { chosen: string; printer: string };

export type OriginalReceiptPrint =
  | { status: "not_queued" }
  | {
      status: "queued" | "printing" | "failed" | "done";
      jobId: string;
      printerId?: string;
      printerName?: string;
      canRetry: boolean;
      /** Only on a failed original: its printer was deleted, so it will never print there. */
      failureCode?: "printer.deleted";
      /**
       * Only on a retryable full invoice's original that a print request sent to a printer that is
       * not this till's invoice printer: the till may not send it there again.
       */
      printerWithdrawn?: true;
      fallback?: InvoiceFallback;
      handover?: { personId: string; confirmedAt: string };
    };
/**
 * What an office printer can be holding an A4 for (`a4HoldCodes`, `packages/db`, pinned to this
 * copy by `scripts/a4-hold-code-copies.test.ts`). The server may send a code this list lacks.
 */
export const a4HoldCodes = [
  "paper_jam",
  "cover_open",
  "paper_out",
  "tray_missing",
  "ink_or_toner_out",
  "output_full",
  "paused",
  "stopped",
] as const;

export type A4HoldCode = (typeof a4HoldCodes)[number];

export type InvoiceDeliveryMedium = "email" | "a4" | "receipt";
/** How one bill's full invoice can be delivered (`/api/invoice-delivery-options`,
 * `apps/server/src/till-working-order-routes.ts`). */
export interface InvoiceDeliveryOptions {
  /** The asking device, which tells a choice saved here from one saved on another device. */
  deviceId?: string;
  /** The printers the device may send the invoice to (`readInvoicePrinterChoices`,
   * `apps/server/src/document-printer-offers.ts`). */
  printers: InvoicePrinterChoice[];
  /** The box has mail set up, and the bill's department receipt, or the default department's, has
   * a contact email. */
  emailAvailable: boolean;
  /** The box has mail set up but neither of those receipts has a contact email; false when mail is
   * not set up. */
  emailNeedsReceiptContact: boolean;
  /** Present while closing the bill would file a correction of its receipt or full invoice. */
  correctionDue?: CorrectionDue;
  bookingCorrections?: Record<string, CorrectionDue & { emailAvailable: boolean }>;
  /** Present while closing a reopened bill would file nothing. */
  nothingToCorrect?: true;
}
export interface CorrectionDue {
  /** The document there is now is a full invoice. */
  fullInvoice: boolean;
  /** While a customer waits: whether the close issues a new invoice or corrects the one there is. */
  files?: "new" | "corrected";
  /** Where the box would email it with no choice; absent when this device may not see it. */
  emailedTo?: string;
}
/** A printer a full invoice can be sent to (`InvoicePrinterChoice`,
 * `apps/server/src/document-printer-offers.ts`). */
export interface InvoicePrinterChoice {
  id: string;
  name: string;
  kind: "a4" | "receipt";
  own: "invoice" | "receipt" | null;
}
/** How a full invoice is delivered, staged with the invoice choice; a bill's read returns it too,
 * a printed choice with the device that saved it, which only that device's payment prints on. */
export type InvoiceDeliveryChoice =
  | { medium: "receipt"; printerId?: string; deviceId?: string }
  | { medium: "a4"; pagePrinterId: string; deviceId?: string }
  | { medium: "email"; recipient: string };
/** One attempt to deliver a full invoice (`readInvoiceDeliveries`, `apps/server/src/invoice-delivery-status.ts`). */
export interface InvoiceDeliveryAttempt {
  id: string | null;
  medium: InvoiceDeliveryMedium;
  designation: "original" | "duplicate";
  status: "queued" | "sending" | "sent" | "failed" | "unknown";
  failureCode: string | null;
  requestedAt: string;
  at: string | null;
  personId: string | null;
  printerHold: string | null;
  printerName?: string;
  invoiceRecipientEmail?: string;
  lateSuccess: boolean;
  /** On a failed email whose cause the box knows (`EmailFailure`,
   * `apps/server/src/unsent-email-cause.ts`): in Change customer's answer, and on the current
   * attempt of `getTransactionDeliveries`. */
  emailFailure?: string;
}
/** A printer the status offers to print the full invoice on (`OfferedPrinter`, `apps/server/src/invoice-delivery-status.ts`). */
export interface InvoiceOfferedPrinter {
  id: string;
  name: string;
  kind: "a4" | "receipt";
}

export interface InvoiceDeliveryStatus {
  current: InvoiceDeliveryAttempt | null;
  originalCompleted: boolean;
  /** The printer of the original that was sent, else of the newest original attempt; null for an email or none. */
  originalPrinterId: string | null;
  actions: {
    retryOriginal: { medium: InvoiceDeliveryMedium } | null;
    retryA4?: InvoiceOfferedPrinter;
    print: {
      printers: InvoiceOfferedPrinter[];
      designation: "original" | "duplicate";
    } | null;
    receiptInstead: { deliveryId: string } | null;
    email: { designation: "original" | "duplicate" } | null;
  };
  history: InvoiceDeliveryAttempt[];
  /** Only on a receipt that stands and is recorded as not delivered or has a stuck print. */
  undelivered?: true;
  /** The printer an `undelivered` receipt's original print waits at; absent when none waits. */
  stuckPrinterId?: string;
}

export class InvoiceDeliveryApi extends CustomerChangeApi {
  readonly #request: TillRequest;
  constructor(request: TillRequest) {
    super(request);
    this.#request = request;
  }
  /**
   * Reprint a FILED sale's customer receipt → `POST /api/sales/:id/reprint`, by the till's own
   * working-order id. Paper only: it files NOTHING and ignores automatic receipt selection. An
   * id naming no filed sale is a 200 no-op; a till with no active receipt printer is refused with
   * `receipt.no_printer` (409). The paper's fixed words
   * and formatting are in `language`, one of `TillInfo.receiptLanguages` or the sale's own,
   * or without one in the language the sale was filed in.
   */
  async reprint(workingOrderId: string, language?: string): Promise<void> {
    await this.#request<void>(
      `/api/sales/${workingOrderId}/reprint`,
      "POST",
      language === undefined ? {} : { language },
    );
  }
  getFiledTicket(
    workingOrderId: string,
    { receiptPreview = false, signal }: ReadOptions & { receiptPreview?: boolean } = {},
  ): Promise<TillSaleResult> {
    const query = receiptPreview ? "?receiptPreview=1" : "";
    return this.#request<TillSaleResult>(
      `/api/sales/${workingOrderId}${query}`,
      "GET",
      undefined,
      signal,
    );
  }
  getReceiptPrintStatus(workingOrderId: string): Promise<OriginalReceiptPrint> {
    return this.#request<OriginalReceiptPrint>(`/api/sales/${workingOrderId}/receipt`, "GET");
  }
  confirmReceiptHandover(workingOrderId: string): Promise<OriginalReceiptPrint> {
    return this.#request<OriginalReceiptPrint>(
      `/api/sales/${workingOrderId}/receipt/handover`,
      "POST",
      {},
    );
  }
  retryReceipt(workingOrderId: string): Promise<{ jobId: string }> {
    return this.#request<{ jobId: string }>(
      `/api/sales/${workingOrderId}/receipt/retry`,
      "POST",
      {},
    );
  }
  /** Null for a simplified invoice. */
  getInvoiceDeliveries(
    workingOrderId: string,
    options: ReadOptions = {},
  ): Promise<InvoiceDeliveryStatus | null> {
    return this.#request<InvoiceDeliveryStatus | null>(
      `/api/sales/${workingOrderId}/deliveries`,
      "GET",
      undefined,
      options.signal,
    );
  }
  getReceiptEmailDeliveries(workingOrderId: string): Promise<InvoiceDeliveryStatus | null> {
    return this.#request<InvoiceDeliveryStatus | null>(
      `/api/sales/${workingOrderId}/deliveries?medium=email`,
      "GET",
    );
  }
  /** Prints the full invoice on `printerId`, which must be the device's invoice printer. */
  requestPrintDelivery(
    workingOrderId: string,
    printerId: string,
    requestKey: string,
  ): Promise<InvoiceDeliveryAttempt> {
    return this.#request<InvoiceDeliveryAttempt>(
      `/api/sales/${workingOrderId}/deliveries`,
      "POST",
      { medium: "print", printerId, requestKey },
    );
  }
  requestEmailDelivery(
    workingOrderId: string,
    recipient: string,
    requestKey: string,
  ): Promise<InvoiceDeliveryAttempt> {
    return this.#request<InvoiceDeliveryAttempt>(
      `/api/sales/${workingOrderId}/deliveries`,
      "POST",
      { medium: "email", recipient, requestKey },
    );
  }
  /** Sends an ended email original again, to the address it was sent to. */
  retryEmailDelivery(
    workingOrderId: string,
    deliveryId: string,
    requestKey: string,
  ): Promise<InvoiceDeliveryAttempt> {
    return this.#request<InvoiceDeliveryAttempt>(
      `/api/sales/${workingOrderId}/deliveries/${deliveryId}/retry`,
      "POST",
      { requestKey },
    );
  }
  /** A waiting A4 or email original goes to the receipt printer instead. */
  switchA4ToReceipt(
    workingOrderId: string,
    deliveryId: string,
    requestKey: string,
  ): Promise<InvoiceDeliveryAttempt> {
    return this.#request<InvoiceDeliveryAttempt>(
      `/api/sales/${workingOrderId}/deliveries/${deliveryId}/to-receipt`,
      "POST",
      { requestKey },
    );
  }
  /** Prints the bill's latest version unless it already has an original print job, as a marked copy if
   * its original was emailed; with `ifOwed`, the bill's own sale instead, only while it is owed. */
  async printReceipt(
    workingOrderId: string,
    { signal, ...body }: { ifOwed?: true } & ReadOptions = {},
  ): Promise<void> {
    await this.#request<void>(`/api/sales/${workingOrderId}/receipt`, "POST", body, signal);
  }
  getTransactionDeliveries(saleId: string): Promise<InvoiceDeliveryStatus> {
    return this.#request(`/api/transactions/${encodeURIComponent(saleId)}/deliveries`, "GET");
  }
  getTransactionReceiptPrint(saleId: string): Promise<OriginalReceiptPrint> {
    return this.#request(`/api/transactions/${encodeURIComponent(saleId)}/receipt-print`, "GET");
  }
  printTransactionInvoice(
    saleId: string,
    printerId: string,
    requestKey: string,
  ): Promise<InvoiceDeliveryAttempt> {
    return this.#request(`/api/transactions/${encodeURIComponent(saleId)}/deliveries`, "POST", {
      medium: "print",
      printerId,
      requestKey,
    });
  }
  emailTransactionInvoice(
    saleId: string,
    recipient: string,
    requestKey: string,
  ): Promise<InvoiceDeliveryAttempt> {
    return this.#request(`/api/transactions/${encodeURIComponent(saleId)}/deliveries`, "POST", {
      medium: "email",
      recipient,
      requestKey,
    });
  }
  retryTransactionEmail(
    saleId: string,
    deliveryId: string,
    requestKey: string,
  ): Promise<InvoiceDeliveryAttempt> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/deliveries/${encodeURIComponent(deliveryId)}/retry`,
      "POST",
      { requestKey },
    );
  }
  transactionReceiptInstead(
    saleId: string,
    deliveryId: string,
    requestKey: string,
  ): Promise<InvoiceDeliveryAttempt> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/deliveries/${encodeURIComponent(deliveryId)}/to-receipt`,
      "POST",
      { requestKey },
    );
  }
  retryTransactionReceipt(saleId: string): Promise<{ jobId: string }> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/receipt-print/retry`,
      "POST",
      {},
    );
  }
  confirmTransactionReceiptHandover(saleId: string): Promise<OriginalReceiptPrint> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/receipt-print/handover`,
      "POST",
      {},
    );
  }
  getTransactionReceipt(saleId: string, options: ReadOptions = {}): Promise<TransactionReceipt> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/receipt`,
      "GET",
      undefined,
      options.signal,
    );
  }
  /**
   * `printerId` is used for this print only; the device's receipt printer stays as it is. Refused
   * with `receipt.printer_unavailable` (409) when this device is not offered it for receipts now.
   */
  async reprintTransaction(saleId: string, language?: string, printerId?: string): Promise<void> {
    await this.#request(`/api/transactions/${encodeURIComponent(saleId)}/reprint`, "POST", {
      ...(language === undefined ? {} : { language }),
      ...(printerId === undefined ? {} : { printerId }),
    });
  }
}
