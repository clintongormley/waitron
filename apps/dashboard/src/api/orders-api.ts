import type { RefundDecision } from "@waitron/ui/src/bill-money/refund-outcome.js";
import { t } from "../i18n/t.js";
import type { BillMoneyBalance, HistoryPayment, RefundOffer } from "@waitron/ui";
import type { RecipientIdentifierType } from "@waitron/country-packs";
import type {
  DashboardCustomerBooking,
  DashboardRequest,
  DownloadedFile,
} from "@waitron/dashboard-kit";
import type {
  AllergenDeclaration as AllergenEntry,
  HardwareUnit,
  PendingDiscountView,
} from "@waitron/shared";
import { ReportingApi } from "./reporting-api.js";

/** Who is writing down dishes for the bill; a payment sends back what it was drawn with. */
export interface BillEditState {
  billId: string;
  editorId: string | null;
  editorName: string | null;
  editorVersion: number;
  draftId: string | null;
  draftRevision: number | null;
}

interface OrderPayment {
  submissionId: string;
  amount: string;
  expectedEdit: BillEditState;
}
/** `drawer` is left out where no till uses one. */
export type OrderCashPayment = OrderPayment & { drawer?: string };
export type OrderTipPayment = OrderPayment & { outstanding: string };

export interface OrderMoney extends BillMoneyBalance {
  unansweredCopy?: boolean;
  revision: number;
  /** Only the bill's own read says this and `edit`; a refund's or a kept tip's answer does not. */
  mayReopen?: boolean;
  edit?: BillEditState;
  /** The most of the tip that may pay what the bill owes; absent when none may. */
  tipToUse?: string;
  overpaid: string;
  billNumber?: number | null;
  billName?: string | null;
  timeZone?: string;
  drawers?: { id: string; name: string }[];
  payments: readonly (HistoryPayment & {
    note?: string;
    refundNeeds?: { inCash: string };
    id: string;
    entry: "manual" | "reader" | null;
    payer?: string;
    uncountedCash?: true;
  })[];
  refundDestinations?: { overpaid: RefundOffer[]; keptTip?: RefundOffer[] };
}

const orderUrl = (id: string) => `/management-api/orders/${encodeURIComponent(id)}`;
type OrderRefund = HistoryPayment["refunds"][number];

/** `null` = not yet reviewed, which is not the same as allergen-free; `{}` = reviewed, none
 * present. */
export type AllergenDeclaration = Record<string, AllergenEntry> | null;

export const ORDER_STATUS_FILTERS = [
  "all",
  "open",
  "waiting_for_payment",
  "left_without_paying",
  "unpaid",
  "paid",
  "deferred_payment",
  "cancelled",
  "voided",
] as const;

export type OrderStatusFilter = (typeof ORDER_STATUS_FILTERS)[number];

export type OrderStatus = Exclude<OrderStatusFilter, "all" | "unpaid">;

export interface OrdersQuery {
  status: OrderStatusFilter;
  from?: string;
  to?: string;
  anyDate: boolean;
  credited: boolean;
  /** Its dates are then the nights the box closed the bills. */
  closedByBox?: true;
  staff?: string;
  table?: string;
  q?: string;
}

export interface OrdersPageQuery extends OrdersQuery {
  page: number;
  sortKey: "" | "opened" | "invoice" | "total";
  sortDirection: "ascending" | "descending";
}

export interface OrderRowDto {
  kind: "bill" | "sale";
  id: string;
  at: string;
  orderNumber: number | null;
  label: string | null;
  partyId: string | null;
  partyName: string | null;
  tables: string[];
  counter: boolean;
  saleId: string | null;
  invoiceNumber: string | null;
  invoiceType: "F1" | "F2" | null;
  correctives: string[];
  status: OrderStatus;
  credited: "in_full" | "in_part" | null;
  total: string;
  stillOwed: string | null;
  staff: { id: string; name: string | null }[];
  departedAt: string | null;
}

export interface OrdersPageDto {
  rows: OrderRowDto[];
  total: number;
  page: number;
  pageSize: number;
  from: string | null;
  to: string | null;
}

export interface OrderRefundDto extends RefundDecision {
  by?: string;
  method: "cash" | "card" | "outside_waitron";
  applied: string;
  tip: string;
  state: string;
  reason: string;
  note?: string;
  createdAt: string;
}

export interface OrderInvoiceReferenceDto {
  number: string;
  saleId: string;
  issueDay: string;
}

const LEFT_OUT = "x-waitron-left-out";
/** What a copy leaves out as somebody else's: the first few, and how many there are. */
export interface LeftOutDto {
  details: string[];
  count: number;
}

/** One visit the search for a customer found. */
export interface FoundVisitDto {
  id: string;
  /** `exact` by an order or invoice number typed in full. */
  part: "exact" | "coming" | "past";
  coming: boolean;
  /** When the order was opened, an online order is collected or a booking's guests come. */
  at: string;
  /** As the row shows them: `detail` under the name, or in its place. */
  customer: { name: string | null; detail: string | null };
  /** Whom a copy of this row is for: null when it shows no more than a number. */
  person: { name: string | null; detail: string | null } | null;
  /** Null for a booking. */
  order:
    | (Pick<
        OrderRowDto,
        "orderNumber" | "label" | "tables" | "counter" | "status" | "credited" | "total"
      > & { online: boolean })
    | null;
  /** The row itself, or the booking its order's guests were seated on. */
  booking: DashboardCustomerBooking | null;
}

export type FoundVisitsDto =
  | { state: "preparing" | "failed" }
  | {
      state: "ready";
      rows: FoundVisitDto[];
      more: boolean;
      /** The venue's. */
      timeZone: string;
    };

/** Who the order is for. A part is missing when there is none or this person may not see it. */
export interface OrderGuestDto {
  booking?: {
    contactName: string;
    contactPhone: string | null;
    partySize: number;
    /** The venue's own calendar day and wall-clock time. */
    bookingDate: string;
    bookingTime: string;
    status: "booked" | "seated" | "completed" | "no_show" | "cancelled";
  };
  /** The other bookings of a bill joined from more than one booked party. */
  moreBookings?: NonNullable<OrderGuestDto["booking"]>[];
  /** `takenOver` when it came with another bill, so this order's number is not the guest's. */
  collection?: { name: string; email: string; wantedAt: string; takenOver?: true };
}

export interface OrderDetailDto {
  otherReissues?: NonNullable<OrderDetailDto["reissue"]>[];
  row: OrderRowDto;
  /** The venue's. */
  timeZone: string;
  guest: OrderGuestDto;
  lines: {
    lineNo: number;
    name: string;
    variantName: string | null;
    quantity: string;
    unitName?: Record<string, string>;
    hardwareUnit?: HardwareUnit;
    total: string;
    listUnitPrice: string | null;
    online?: true;
    creditedTo: string | null;
    creditedToName?: string | null;
    sent: boolean;
    sentNutrition: { allergens: AllergenDeclaration; dietaryDeclarations: string[] } | null;
  }[];
  /** An open bill's pending discounts, which its lines' totals do not yet take off. */
  discounts: PendingDiscountView[];
  /** What the day close took off, a night at a time; a dish with no `total` shows no price. */
  takenOffByBox: {
    at: string;
    dishes: (Pick<
      OrderDetailDto["lines"][number],
      "name" | "variantName" | "quantity" | "unitName" | "hardwareUnit"
    > & { total: string | null })[];
  }[];
  invoices: (OrderInvoiceReferenceDto & {
    kind: "invoice" | "corrective" | "replacement";
    cancellation?: true;
    invoiceType?: "F1" | "F2" | "R1" | "R4" | "R5";
    recipient?: {
      taxId: string;
      legalName: string;
      countryCode: string;
      address: string;
      identifierType?: RecipientIdentifierType;
      identifierCountryCode?: string;
    };
    taxpayerDomicile?: string;
    issuedAt: string;
    total: string;
    orderAmount?: string;
    givenBack?: true;
    rungBy: string | null;
    closedByBox?: true;
    undelivered?: true;
  })[];
  advanceInvoices?: OrderDetailDto["invoices"];
  /** Null unless the bill's receipt was made a full invoice, or its full invoice was moved to
   * another customer or invoiced again with the same customer's corrected details. */
  reissue: {
    /** Set when the bill's full invoice was moved to another customer. */
    moved?: true;
    /** Set when the bill's full invoice was invoiced again to the same customer. */
    correctedDetails?: true;
    invoice: OrderInvoiceReferenceDto & { customer: string };
    credit: OrderInvoiceReferenceDto & { replacement: OrderInvoiceReferenceDto | null };
  } | null;
  tenders: { method: string; amount: string; tip: string; refunds?: OrderRefundDto[] }[];
  payments: {
    note?: string;
    method: string;
    state: string;
    applied: string;
    tip: string;
    createdAt: string;
    refunds: OrderRefundDto[];
  }[];
  party: {
    name: string | null;
    guestCount: number | null;
    openedAt: string;
    closedAt: string | null;
    openedBy: string | null;
    openedByCustomer?: true;
    closedAtDayClose?: true;
    closedAutomatically?: true;
    closedBy: string | null;
    tables: string[];
  } | null;
  departure: {
    recordedAt: string;
    reason: string;
    recordedBy: string | null;
    authorizedBy: string | null;
    closedByBox?: true;
    amount: string;
  } | null;
  reprints: {
    requestedAt: string;
    personId: string;
    personName: string | null;
    printerName: string;
  }[];
  /** Null unless the bill's invoice is a full invoice. */
  deliveries: OrderDeliveries | null;
  invoicePdfDownloads: { requestedAt: string; personId: string; personName: string | null }[];
}
/** One attempt to deliver a full invoice (`readInvoiceDeliveries`, `apps/server/src/invoice-delivery-status.ts`). */
export interface OrderDeliveryAttempt {
  id: string;
  medium: "email" | "a4" | "receipt";
  designation: "original" | "duplicate";
  status: "queued" | "sending" | "sent" | "failed" | "unknown";
  failureCode: string | null;
  requestedAt: string;
  at: string | null;
  personId: string | null;
  personName: string | null;
  /** What the office printer holds an A4 for; the server may send a code `holdReason` has no words for. */
  printerHold: string | null;
  invoiceRecipientEmail?: string;
  lateSuccess: boolean;
}
/** A printer the Orders screen may print a full invoice on. */
export interface OfferedPrinter {
  id: string;
  name: string;
  kind: "a4" | "receipt";
}

export interface OrderDeliveries {
  current: OrderDeliveryAttempt | null;
  originalCompleted: boolean;
  /** The printer the original went to; null when it went by email or there is none. */
  originalPrinterId: string | null;
  actions: {
    retryOriginal: { medium: OrderDeliveryAttempt["medium"] } | null;
    /** Every active printer: receipt printers first, then A4 printers. */
    print: {
      printers: OfferedPrinter[];
      designation: OrderDeliveryAttempt["designation"];
    } | null;
    receiptInstead: { deliveryId: string } | null;
    /** Offered while nothing but a stuck receipt print is on its way and the server can send invoice
     * email now. */
    email: { designation: OrderDeliveryAttempt["designation"] } | null;
  };
  /** Newest first, the current attempt included. */
  history: OrderDeliveryAttempt[];
}

/** Above two SumUp calls in turn of 20 seconds each. A Stripe check can take longer; the box carries on with it. */
export const CARD_PROVIDER_LIMIT_MS = 50_000;

export class OrdersApi extends ReportingApi {
  readonly #request: DashboardRequest;
  constructor(request: DashboardRequest) {
    super(request);
    this.#request = request;
  }
  listOrdersPage(query: OrdersPageQuery): Promise<OrdersPageDto> {
    const params = new URLSearchParams();
    if (query.status !== "all") params.set("status", query.status);
    if (query.anyDate) params.set("anyDate", "true");
    else if (query.from !== undefined && query.to !== undefined) {
      params.set("from", query.from);
      params.set("to", query.to);
    }
    if (query.credited) params.set("credited", "true");
    if (query.closedByBox) params.set("closedByBox", "true");
    if (query.staff !== undefined) params.set("staff", query.staff);
    if (query.table !== undefined) params.set("table", query.table);
    if (query.q !== undefined) {
      params.set("q", query.q);
      params.set("counterLabel", t("orders.counter"));
    }
    params.set("page", String(query.page));
    params.set("sortKey", query.sortKey);
    params.set("sortDirection", query.sortDirection);
    return this.#request<OrdersPageDto>(`/management-api/orders?${params}`, "GET");
  }
  /** Every row of the first `pages` pages. A POST, so that no address holds what was typed. */
  findCustomers(text: string, pages: number): Promise<FoundVisitsDto> {
    return this.#request("/management-api/customers/find", "POST", { text, pages });
  }
  /** One ZIP with what `visits` hold about the people their rows are for. */
  async downloadCustomerCopy(
    visits: readonly FoundVisitDto[],
  ): Promise<DownloadedFile & { leftOut: LeftOutDto | null }> {
    const body = {
      visits: visits.map(({ id, person }) => ({ id, ...(person ?? { name: null, detail: null }) })),
    };
    const file = await this.#request<DownloadedFile>(
      "/management-api/customers/copy",
      "POST",
      body,
      { as: "file", headers: [LEFT_OUT] },
    );
    const told = file.headers![LEFT_OUT];
    return { ...file, leftOut: told ? JSON.parse(decodeURIComponent(told)) : null };
  }
  listOrderStaff(): Promise<{ staff: { id: string; name: string | null }[] }> {
    return this.#request("/management-api/orders/staff", "GET");
  }
  getOrder(id: string): Promise<OrderDetailDto> {
    return this.#request(`/management-api/orders/${encodeURIComponent(id)}`, "GET");
  }
  terminalRefund(
    id: string,
    amount: string | null | undefined,
  ): Promise<import("@waitron/ui").TerminalReply> {
    return this.#request(`${orderUrl(id)}/terminal-refund`, "POST", { amount });
  }
  getOrderMoney(id: string): Promise<OrderMoney> {
    return this.#request(`${orderUrl(id)}/money`, "GET", undefined, { passive: true });
  }
  reopenOrder(id: string, expectedRevision: number): Promise<void> {
    return this.#request(`${orderUrl(id)}/reopen`, "POST", { expectedRevision });
  }
  closeReopenedOrder(id: string, expectedRevision: number): Promise<void> {
    return this.#request(`${orderUrl(id)}/close-reopened`, "POST", { expectedRevision });
  }
  payOrderInCash(id: string, payment: OrderCashPayment): Promise<unknown> {
    return this.#request(`${orderUrl(id)}/payments`, "POST", payment);
  }
  payOrderFromTip(id: string, payment: OrderTipPayment): Promise<unknown> {
    return this.#request(`${orderUrl(id)}/use-tip`, "POST", payment);
  }
  keepOrderOverpayment(id: string, submissionId: string, overpaid: string): Promise<OrderMoney> {
    return this.#request(
      `${orderUrl(id)}/overpaid/keep-as-tip`,
      "POST",
      {
        submissionId,
        overpaid,
      },
      { timeLimitMs: CARD_PROVIDER_LIMIT_MS },
    );
  }
  refundOrderOverpayment(
    id: string,
    paymentId: string,
    request: {
      submissionId: string;
      reason: string;
      manualConfirmed?: true;
      drawer?: string;
      balanceSeen?: string;
      split?: true;
      cashInstead?: true;
      outside?: true;
      outsideNote?: string;
    } & ({ appliedAmount: string } | { keptTip: true; tipAmount: string }),
  ): Promise<{ refund: OrderRefund; balance: OrderMoney }> {
    return this.#request(
      `${orderUrl(id)}/payments/${encodeURIComponent(paymentId)}/refunds`,
      "POST",
      "keptTip" in request
        ? { ...request, appliedAmount: "0.00" }
        : { ...request, tipAmount: "0.00", overpaid: true },
      { timeLimitMs: CARD_PROVIDER_LIMIT_MS },
    );
  }
  resolveOrderRefund(id: string, refundId: string): Promise<{ outcome: OrderRefund["state"] }> {
    return this.#request(`${orderUrl(id)}/refunds/${encodeURIComponent(refundId)}/resolve`, "POST");
  }
  getOrderPrinters(): Promise<{ id: string; name: string }[]> {
    return this.#request("/management-api/orders/printers", "GET");
  }
  reprintOrder(id: string, printerId: string): Promise<{ jobId: string; invoiceNumber: string }> {
    return this.#request(`/management-api/orders/${encodeURIComponent(id)}/reprint`, "POST", {
      printerId,
    });
  }
  requestOrderPrintDelivery(
    id: string,
    printerId: string,
    requestKey: string,
  ): Promise<OrderDeliveryAttempt & { invoiceNumber: string }> {
    return this.#request(
      `/management-api/orders/${encodeURIComponent(id)}/invoice-deliveries`,
      "POST",
      { medium: "print", printerId, requestKey },
    );
  }
  requestOrderEmailDelivery(
    id: string,
    recipient: string,
    requestKey: string,
  ): Promise<OrderDeliveryAttempt> {
    return this.#request(
      `/management-api/orders/${encodeURIComponent(id)}/invoice-deliveries`,
      "POST",
      { medium: "email", recipient, requestKey },
    );
  }
  /** Emails the invoice again to the address recorded on the ended attempt. */
  retryOrderEmailDelivery(
    id: string,
    deliveryId: string,
    requestKey: string,
  ): Promise<OrderDeliveryAttempt> {
    return this.#request(
      `/management-api/orders/${encodeURIComponent(id)}/invoice-deliveries/${encodeURIComponent(deliveryId)}/retry`,
      "POST",
      { requestKey },
    );
  }
  /** The bill's full invoice as a PDF copy; the server records who downloaded it. */
  downloadOrderInvoicePdf(id: string): Promise<Blob> {
    return this.#request<Blob>(
      `/management-api/orders/${encodeURIComponent(id)}/invoice-pdf`,
      "POST",
      undefined,
      { as: "blob" },
    );
  }
}
