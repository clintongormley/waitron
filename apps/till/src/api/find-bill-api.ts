import { namedPayments, type BookingBalance } from "@waitron/ui/src/booking-refund.js";
import type { TableBooking } from "@waitron/ui/src/booking-payment-line.js";
import type { InvoiceRecipient } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import type { BillPaymentRequest, BillPaymentResult } from "./payments-api.js";
import { DrawerApi } from "./drawer-api.js";
import type {
  BillsQuery,
  TransactionsQuery,
  FindBillPage,
  BillRow,
  TransactionsPage,
  FindBillOptions,
  FoundBooking,
  BookingChange,
  BookingDestination,
} from "./find-bill-types.js";
import type {
  GiveBackView,
  GiveBackRequest,
  GiveBackPreview,
  GiveBackWrite,
  GiveBackOutcome,
  CorrectiveDelivery,
} from "./give-back-types.js";
import type {
  InvoiceCorrectionCashRequest,
  InvoiceCorrectionCashGiven,
  RefundsUnderWay,
  InvoiceCorrectionView,
  InvoiceCorrectionFileRequest,
} from "./invoice-correction-types.js";
import type { PartyBill } from "./floor-api.js";
import type { StaffMember } from "./device-session-api.js";
import type { BillEditExpected, BillEditState } from "./order-types.js";
import type {
  RefundableTender,
  TenderRefundRequest,
  TenderRefundView,
  TenderRefundAcknowledgment,
} from "./tender-refund-types.js";
import type { TillRequest, ReadOptions } from "./till-request.js";

/** What a close as a deferred payment reads of a bill: of one not yet invoiced, the invoice the
 * close would issue. Find a bill's single bill read sends it only for a bill it shows for
 * collection, or a placed Counter bill, that passes Defer payment's checks on the bill itself, to a
 * device whose profile may close bills that way; null otherwise. */
export type FoundBillClose = Pick<
  PartyBill,
  | "revision"
  | "total"
  | "invoiceType"
  | "recipient"
  | "invoiceDelivery"
  | "latestCustomer"
  | "latestCustomerTaxId"
> & { receiptLanguage: string };

/** Find a bill's close as a deferred payment: what it repeats of the bill, and the edit state the
 * bill was read with, which every confirm sends. */
export interface FoundDeferredOffer {
  bill: FoundBillClose & Pick<PartyBill, "workingOrderId" | "invoiceNumber" | "outstanding">;
  expectedEdit: BillEditExpected | null;
}

function findBillParams(query: BillsQuery | TransactionsQuery): string {
  const params = new URLSearchParams({ q: query.q, page: String(query.page) });
  if (query.staffId !== undefined) params.set("staffId", query.staffId);
  if ("dates" in query) {
    if (query.departmentId !== undefined) params.set("departmentId", query.departmentId);
    if (query.zoneId !== undefined) params.set("zoneId", query.zoneId);
    params.set("preset", query.dates.preset);
    if (query.dates.preset === "custom") {
      params.set("from", query.dates.from);
      params.set("to", query.dates.to);
    }
    if (query.status !== undefined) params.set("status", query.status);
    if (query.type !== undefined) params.set("type", query.type);
  } else {
    params.set("sort", query.sort.key);
    params.set("direction", query.sort.direction);
    if (query.owed === true) params.set("owed", "true");
    if (query.counter === true) params.set("counter", "true");
  }
  return params.toString();
}

export interface InvoiceLookupRow {
  workingOrderId: string;
  invoiceNumber: string;
  issuedAt: string;
  customerName: string;
  total: string;
}

export interface BillLookupRow {
  counter?: true;
  billNumber?: number;
  restoredCards?: { payment: import("./payments-api.js").BillPaymentView; number: number }[];
  workingOrderId: string;
  orderNumber: number | null;
  label: string | null;
  partyName: string | null;
  tables: string[];
  invoiceNumber: string | null;
  openedAt: string;
  departedAt: string | null;
  status: "waiting_for_payment" | "left_without_paying";
  stillOwed: string;
  failedCountedCard?: string;
  /** The bill's receipt, set only while staff may make it a full invoice: full invoices are on and
   * the receipt has not been made one. */
  receiptSaleId?: string | undefined;
  /** What a close as a deferred payment repeats, set only while the bill is offered that way. */
  deferred?: FoundDeferredOffer | undefined;
  /** Set only while Reopen bill is offered: the bill was left unpaid at a table whose party has
   * since closed, so the reopened bill needs a table or the counter. `customer` is the legal name
   * a full invoice names, which the question names; null on a receipt never made one. */
  reopenElsewhere?: { customer: string | null } | undefined;
  /** Set only while Close without paying is offered: the bill the box left unpaid, as it was read. */
  cancels?: { edit: BillEditExpected; revisions: FoundCancelRevision } | undefined;
}

/** The revision Close without paying sends for a bill at a table, or for one with none. */
export type FoundCancelRevision = { expectedPartyRevision?: number; expectedRevision?: number };

export class FindBillApi extends DrawerApi {
  readonly #request: TillRequest;
  constructor(request: TillRequest) {
    super(request);
    this.#request = request;
  }
  lookUpInvoices(q: string, options: ReadOptions = {}): Promise<{ invoices: InvoiceLookupRow[] }> {
    return this.#request<{ invoices: InvoiceLookupRow[] }>(
      `/api/invoices/lookup?q=${encodeURIComponent(q)}`,
      "GET",
      undefined,
      options.signal,
    );
  }
  listBills(query: BillsQuery, options: ReadOptions = {}): Promise<FindBillPage<BillRow>> {
    return this.#request(`/api/bills?${findBillParams(query)}`, "GET", undefined, options.signal);
  }
  listTransactions(query: TransactionsQuery, options: ReadOptions = {}): Promise<TransactionsPage> {
    return this.#request(
      `/api/transactions?${findBillParams(query)}`,
      "GET",
      undefined,
      options.signal,
    );
  }
  /** `authorizers` are who may approve a change by PIN. */
  getBooking(
    id: string,
  ): Promise<{ emailAvailable: boolean; booking: FoundBooking; authorizers: StaffMember[] }> {
    return this.#request(`/api/bookings/${encodeURIComponent(id)}`, "GET");
  }
  assignBookingPayments(
    booking: FoundBooking,
    destination: BookingDestination,
    submissionId: string,
  ): Promise<{ workingOrderId: string }> {
    return this.#request(`/api/bookings/${encodeURIComponent(booking.id)}/assign`, "POST", {
      ...destination,
      submissionId,
      payments: booking.payments
        .filter((payment) => payment.waiting)
        .map(({ saleId, left }) => ({ saleId, left })),
    });
  }
  takeBookingPayment(
    id: string,
    request: {
      submissionId: string;
      amount: string;
      readerId?: string;
      simulationOutcome?: BillPaymentRequest["simulationOutcome"];
      invoice: { kind: "ticket" } | { kind: "full"; recipient: InvoiceRecipient };
      delivery: CorrectiveDelivery;
      override?: TenderRefundRequest["override"];
    },
    options: ReadOptions = {},
  ): Promise<BillPaymentResult> {
    return this.#request(
      `/api/bookings/${encodeURIComponent(id)}/payments`,
      "POST",
      request,
      options.signal,
    );
  }
  alsoBooked(id: string, tableId: string, date: string): Promise<TableBooking[]> {
    return this.#request(
      `/api/bookings/${encodeURIComponent(id)}/also-booked?${new URLSearchParams({ tableId, date })}`,
      "GET",
    );
  }
  async changeBooking(
    id: string,
    change: BookingChange,
    override?: TenderRefundRequest["override"],
  ): Promise<void> {
    await this.#request(`/api/bookings/${encodeURIComponent(id)}`, "PATCH", {
      ...change,
      override,
    });
  }
  async cancelBooking(
    id: string,
    override?: TenderRefundRequest["override"],
    settlement?: { payments: readonly BookingBalance[] } & (
      | { deposit?: "keep" }
      | {
          deposit: "give_back";
          place: string;
          note?: string;
          tenderId?: string;
          submissionId?: string;
        }
    ),
  ): Promise<
    (GiveBackOutcome & { receiptFailed?: never }) | { receiptFailed: true; parts?: never } | void
  > {
    return this.#request(`/api/bookings/${encodeURIComponent(id)}/cancel`, "POST", {
      override,
      ...(settlement && { ...settlement, payments: namedPayments(settlement) }),
    });
  }
  getFindBill(
    workingOrderId: string,
    options: ReadOptions = {},
  ): Promise<
    BillRow & {
      edit: BillEditState | null;
      close: FoundBillClose | null;
      pendingReader?: true;
      failedCountedCard?: string;
      billNumber?: number;
      restoredCardIds?: string[];
      partyClosed?: true;
      cancellable?: FoundCancelRevision;
      /** As {@link PartyBill.latestCustomer}. */
      latestCustomer?: string;
    }
  > {
    return this.#request(
      `/api/bills/${encodeURIComponent(workingOrderId)}`,
      "GET",
      undefined,
      options.signal,
    );
  }
  /** The address that opens one table bill on a guest's phone. */
  billLink(partyId: string, billId: string, options: ReadOptions = {}): Promise<{ url: string }> {
    return this.#request(
      `/api/parties/${encodeURIComponent(partyId)}/bills/${encodeURIComponent(billId)}/link`,
      "POST",
      undefined,
      options.signal,
    );
  }
  findBillOptions(options: ReadOptions = {}): Promise<FindBillOptions> {
    return this.#request("/api/find-bill/options", "GET", undefined, options.signal);
  }
  /** `invoiceCorrectionId`, the sale's open correction, also lists the payments of each deposit it
   * took off that the correction gives money back from. */
  getRefundableTenders(
    saleId: string,
    options: ReadOptions & { invoiceCorrectionId?: string } = {},
  ): Promise<RefundableTender[]> {
    const correction =
      options.invoiceCorrectionId === undefined
        ? ""
        : `?invoiceCorrectionId=${encodeURIComponent(options.invoiceCorrectionId)}`;
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/refundable-tenders${correction}`,
      "GET",
      undefined,
      options.signal,
    );
  }
  refundTransaction(saleId: string, request: TenderRefundRequest): Promise<TenderRefundView> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/refunds`,
      "POST",
      request,
    );
  }
  terminalRefund(
    id: string,
    amount: string | null | undefined,
    sale: boolean,
  ): Promise<import("@waitron/ui").TerminalReply> {
    return this.#request(
      `/api/${sale ? "transactions" : "working-orders"}/${encodeURIComponent(id)}/terminal-refund`,
      "POST",
      { amount },
    );
  }
  readGiveBack(saleId: string, options: ReadOptions = {}): Promise<GiveBackView> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/give-back`,
      "GET",
      undefined,
      options.signal,
    );
  }
  previewGiveBack(saleId: string, request: GiveBackRequest): Promise<GiveBackPreview> {
    return this.#request(
      `/api/transactions/${encodeURIComponent(saleId)}/give-back/preview`,
      "POST",
      request,
    );
  }
  giveBack(saleId: string, { request, ...rest }: GiveBackWrite): Promise<GiveBackOutcome> {
    // Copied by name, so a stray property on `request` never reaches the server's top-level fields.
    const fields = {
      purpose: request.purpose,
      lineIds: request.lineIds,
      portionCounts: request.portionCounts,
      allocation: request.allocation,
      amount: request.amount,
      extra: request.extra,
      way: request.way,
      cashInstead: request.cashInstead,
      cashAmount: request.cashAmount,
      cancelCollectionId: request.cancelCollectionId,
      correctiveDelivery: request.correctiveDelivery,
    } satisfies Record<keyof GiveBackRequest, unknown>;
    return this.#request(`/api/transactions/${encodeURIComponent(saleId)}/give-back`, "POST", {
      ...fields,
      ...rest,
    });
  }
  giveInvoiceCorrectionCash(
    correctionId: string,
    request: InvoiceCorrectionCashRequest,
  ): Promise<InvoiceCorrectionCashGiven> {
    return this.#request(
      `/api/invoice-corrections/${encodeURIComponent(correctionId)}/cash`,
      "POST",
      request,
    );
  }
  listInvoiceCorrections(options: ReadOptions = {}): Promise<RefundsUnderWay> {
    return this.#request("/api/invoice-corrections", "GET", undefined, options.signal);
  }
  getInvoiceCorrection(
    correctionId: string,
    options: ReadOptions = {},
  ): Promise<InvoiceCorrectionView> {
    return this.#request(
      `/api/invoice-corrections/${encodeURIComponent(correctionId)}`,
      "GET",
      undefined,
      options.signal,
    );
  }
  /** Files the correction for the money given back so far; `expectedSplit` is the split shown. */
  fileInvoiceCorrection(
    correctionId: string,
    request: InvoiceCorrectionFileRequest,
  ): Promise<InvoiceCorrectionView> {
    return this.#request(
      `/api/invoice-corrections/${encodeURIComponent(correctionId)}/file`,
      "POST",
      request,
    );
  }
  /** Ends the correction without filing: discarded with nothing back, or closed keeping its
   * refunds when filing it is refused for good. */
  closeInvoiceCorrection(
    correctionId: string,
    request: { override?: InvoiceCorrectionFileRequest["override"] },
  ): Promise<InvoiceCorrectionView> {
    return this.#request(
      `/api/invoice-corrections/${encodeURIComponent(correctionId)}/close`,
      "POST",
      request,
    );
  }
  getTenderRefund(refundId: string, options: ReadOptions = {}): Promise<TenderRefundView> {
    return this.#request(
      `/api/tender-refunds/${encodeURIComponent(refundId)}`,
      "GET",
      undefined,
      options.signal,
    );
  }
  retryTenderRefund(
    refundId: string,
    override?: TenderRefundRequest["override"],
  ): Promise<TenderRefundView> {
    return this.#request(
      `/api/tender-refunds/${encodeURIComponent(refundId)}/retry`,
      "POST",
      override === undefined ? {} : { override },
    );
  }
  getTenderRefundAcknowledgment(
    refundId: string,
    options: ReadOptions = {},
  ): Promise<TenderRefundAcknowledgment> {
    return this.#request(
      `/api/tender-refunds/${encodeURIComponent(refundId)}/receipt`,
      "GET",
      undefined,
      options.signal,
    );
  }
  async reprintTenderRefund(refundId: string, language?: string): Promise<void> {
    await this.#request(
      `/api/tender-refunds/${encodeURIComponent(refundId)}/reprint`,
      "POST",
      language === undefined ? {} : { language },
    );
  }
}
