import type { ServiceZoneSummary } from "./menu-api.js";
import type { HardwareUnit } from "@waitron/shared";
import type { RecipientIdentifierType } from "@waitron/country";
import type { BookingPaymentFacts } from "@waitron/ui/src/booking-payment-line.js";
export type FindBillDates =
  | { preset: "today" | "yesterday" | "business-day" | "last-7-days" | "this-month" }
  | { preset: "custom"; from: string; to: string }
  | { preset: "any" }
  /** Every date when the box can search them all, otherwise today. */
  | { preset: "unchosen" };
export type FindBillSort = { key: string; direction: "ascending" | "descending" };
export type FindBillQuery = { q: string; page: number; staffId?: string };
export type BillState = "unpaid" | "held" | "part-paid" | "paid-not-handed-over";
export type TransactionType =
  | "sale"
  | "full-invoice"
  | "correction"
  | "full-correction"
  | "cancellation"
  | "full-cancellation"
  | "replacement"
  | "full-replacement"
  | "receipt-credit"
  | "refund";
export type TenderMethod = "cash" | "card" | "voucher" | "deferred" | "other" | "outside_waitron";
/** `owed` and `counter` together ask for the bills either one names. */
export type BillsQuery = FindBillQuery & {
  sort: FindBillSort;
  owed?: true;
  counter?: true;
};
/**
 * `corrective` asks for every `correction`, `full-correction`, `cancellation`, `full-cancellation`,
 * `replacement`, `full-replacement` and `receipt-credit`.
 */
export type TransactionKind = TransactionType | "corrective" | "overpaid";
export type TransactionsQuery = FindBillQuery & {
  dates: FindBillDates;
  departmentId?: string;
  zoneId?: string;
  type?:
    TransactionKind | "paid" | "cancelled" | "deferred" | "open" | "all" | "bills" | "payments";
  status?:
    | "parked"
    | "reopened"
    | "to-pay"
    | "preparing"
    | "ready"
    | "received"
    | "pending"
    | "failed"
    | "declined"
    | "outside";
};
export type FindBillPage<Row> = {
  rows: Row[];
  total: number;
  page: number;
  pageSize: 50;
};
export type DateWindow = { startAt: string; endAt: string; from: string; to: string } | null;
export type FindBillOptions = {
  timeZone: string;
  transactionStaff: { id: string; name: string }[];
};

export interface BillRow {
  revision?: number;
  expectedPartyRevision?: number;
  copiedCollection?: {
    name: string;
    wantedAt: string;
    payBy: string | null;
    revision: number;
    items: {
      name: string;
      quantity: string;
      unitName?: Record<string, string>;
      hardwareUnit?: HardwareUnit;
      note: null;
      extras: {
        name: string;
        quantity: string;
        unitName?: Record<string, string>;
        hardwareUnit?: HardwareUnit;
      }[];
    }[];
  };
  workingOrderId: string;
  openedAt: string;
  orderNumber: number;
  label: string | null;
  partyId: string | null;
  partyName: string | null;
  tables: string[];
  zoneId: string | null;
  zoneName: string | null;
  staff: { id: string; name: string | null }[];
  itemCount: number;
  total: string;
  paid: string;
  stillOwed: string;
  countedPending?: true;
  state: BillState;
  earlierDay: boolean;
  /** Reopened, and its table has finished; `correctionDue` when only closing it is left. */
  offTable?: { paidAt: string | null; correctionDue?: true };
  /** The sale the bill issued; absent while it has none. */
  saleId?: string;
  /** That sale was made a full invoice, or reissued by Change customer. */
  reissued?: true;
  invoiceNumber: string | null;
  departedAt: string | null;
  orderStatus: "open" | "placed" | "settled" | "abandoned";
  collectionStatus: "waiting_for_payment" | "left_without_paying" | null;
  invoiceType: "F1" | "F2";
  /** A full invoice's customer; null for a receipt. */
  recipient: {
    taxId: string;
    legalName: string;
    identifierType?: RecipientIdentifierType;
    identifierCountryCode?: string;
  } | null;
}

export interface KeptTipShare {
  paymentId: string;
  amount: string;
  remaining: string;
  refundable: string;
  pending: string;
  keptAt: string;
  keptBy: string;
  refunds: {
    amount: string;
    method: "cash" | "card" | "outside_waitron";
    by?: string;
    at: string;
  }[];
}

export interface TransactionRow {
  closedAtDayClose?: true;
  issuedAtDayClose?: true;
  businessDay?: string;
  keptTips?: KeptTipShare[];
  billNumber?: number | null;
  transactionId: string;
  refundId: string | null;
  saleId: string | null;
  workingOrderId: string | null;
  orderNumber: number | null;
  zoneName: string | null;
  scopeOrderIds: string[];
  issuedAt: string;
  invoiceNumber: string | null;
  type: TransactionType | "tip" | "overpaid";
  /** A receipt or full invoice whose corrections leave nothing of its meal: it stands at zero and no
   * advance still pays for part of it. */
  cancelled?: true;
  tableName: string | null;
  /** The tables alone, where `tableName` may hold a guest's name. */
  tables?: string;
  guestName?: string;
  customerName: string | null;
  methods: { method: TenderMethod; last4: string | null }[];
  staff: { id: string; name: string | null } | null;
  amount: string;
  amountMatch: "amount" | "payment" | null;
}
/** A Find a bill row opened, with the line its receipt shows under the number. */
export interface TransactionOpen {
  row: TransactionRow;
  found?: string;
}
/** A booking still to come. `bookingDate` is `YYYY-MM-DD` and `bookingTime` `HH:MM:SS`, both the
 * venue's own. */
export interface UpcomingBooking {
  past?: true;
  id: string;
  bookingDate: string;
  bookingTime: string;
  partySize: number;
  contactName: string;
  tables: { id: string | null; name: string }[];
}
export type FoundBookingPayment = BookingPaymentFacts & {
  usedOn: (BookingPaymentFacts["usedOn"] & { countsOnOpenBill?: true }) | null;
  saleId: string;
  waiting: boolean;
  left: string | null;
};
type BookingParty = { partyId: string; expectedPartyRevision: number };
type BookingBill = {
  workingOrderId: string;
  revision: number;
  reopen?: true;
  approver?: { personId: string; pin: string };
};
export type BookingDestination =
  BookingParty | (BookingParty & BookingBill) | (BookingBill & { partyId?: never });
export interface FoundBooking extends UpcomingBooking {
  chosenBy: "person" | "waitron";
  until?: string;
  move?: {
    fromOrderId: string;
    fromRevision: number;
    payments: { saleId: string; left: string }[];
  };
  paymentDay: boolean;
  contactPhone: string | null;
  notes: string | null;
  status: string;
  payments: FoundBookingPayment[];
}
/** `bookingTime` is `HH:MM`; a field left out stays as it is. The box refuses a date or a time
 * without the other. */
export interface BookingChange {
  bookingDate?: string;
  bookingTime?: string;
  partySize?: number;
  tableId?: string | null;
  single?: true;
}
interface OpenBill extends BillRow {
  unsent?: boolean;
  unpriced?: boolean;
  deferred?: boolean;
  priceAfterRefunds?: string;
  refunded?: string;
}
export type OpenRow = { transactionId: string; issuedAt: string } & (
  | { bill: OpenBill }
  | { correction: import("./invoice-correction-types.js").OpenInvoiceCorrection }
  | { refund: import("./invoice-correction-types.js").WaitingCardRefund }
  | { refundBillId: string; tables: string[]; amount: string; orderNumber: number }
);
export interface FoundPayment {
  transactionId: string;
  issuedAt: string;
  payment: {
    id: string;
    saleId: string | null;
    workingOrderId: string | null;
    place: string | null;
    orderNumber: number | null;
    bill?: BillRow;
    abandoned?: boolean;
    state: "received" | "pending" | "failed" | "declined";
    name: string | null;
    amount: string;
    total: string | null;
    tip: string;
    method: TenderMethod;
    last4: string | null;
  };
}
export type FoundRow = TransactionRow | OpenRow | FoundPayment;
export type TransactionsPage = FindBillPage<FoundRow> &
  Partial<FindBillOptions> & {
    zones?: Omit<ServiceZoneSummary, "serviceMode">[];
    /** Bookings the search found, the soonest first; absent on every page but the first. */
    upcoming?: UpcomingBooking[];
    /** What the list covers; null is every date. */
    dates: DateWindow;
    /** More rows match than `total` counts. */
    more?: true;
  };

/** Where an invoice's sale was. */
export type SalePlace = Pick<
  TransactionRow,
  "tableName" | "orderNumber" | "zoneName" | "customerName"
>;
