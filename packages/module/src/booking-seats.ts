import type { Database, Transaction } from "@waitron/db";
import type { AllergenCode, Decimal } from "@waitron/shared";
import type { BookingTableOffLayout } from "./floor-annotations.js";

/** A full invoice's customer as a request names it; core checks every field. */
export interface InvoiceRecipientInput {
  taxId: string;
  identifierType?: string;
  identifierCountryCode?: string;
  legalName: string;
  address: string;
  countryCode: string;
}

/** How a booking payment's receipt or full invoice reaches the guest, as staff chose it. */
export type BookingDocumentDelivery =
  { medium: "print"; printerId: string } | { medium: "email"; recipient: string };

/** The printers one kind of document may be printed on, by name. */
export interface BookingDocumentPrinters {
  printers: {
    id: string;
    name: string;
    paper: "58mm" | "80mm" | "a4" | "letter";
    /** Only the venue's own printer for the document is offered switched off: its print waits. */
    switchedOff: boolean;
  }[];
  /** The venue's own printer for the document, else the only one offered. */
  startsOn: string | null;
}

/** The ways a booking payment's document can go now. */
export interface BookingPaymentDelivery {
  drawers: { id: string; name: string }[];
  receipt: BookingDocumentPrinters;
  invoice: BookingDocumentPrinters;
  emailAvailable: boolean;
}

export interface IssueBookingAdvanceRequest {
  bookingId: string;
  tableId: string | null;
  amount: Decimal;
  place: string;
  note?: string;
  /** The venue day the money arrived, `YYYY-MM-DD`. */
  receivedOn: string;
  bookingDate: string;
  partySize: number;
  invoice: { kind: "ticket" } | { kind: "full"; recipient: InvoiceRecipientInput };
  /** Null when no way was chosen: the document is then listed as not delivered. */
  delivery: BookingDocumentDelivery | null;
  operatorId: string;
}

/** Emailed to the guest, printed on the named venue printer, or neither. */
export type CorrectiveGoes = "email" | { kind: "print"; printer: string } | "none";

export interface DescribedAdvance {
  note?: string;
  place:
    | "outside_waitron"
    | { id: string; name: string; opening: "waiting" | "failed" | "unknown" | "done" };
  saleId: string;
  documentSaleId: string;
  /** The current document's number: a ticket made a full invoice reads as that invoice. */
  invoiceNumber: string;
  issuedOn: string;
  total: Decimal;
  kind: "ticket" | "full";
  /** No bill holds it and its correctives leave something, whatever the booking's day or status. */
  waiting: boolean;
  /** What its correctives leave, while it is waiting. */
  left: Decimal | null;
  /** What a No-show, Cancel or Refund… recorded for it, on the venue day its corrective was issued. */
  outcome:
    | { kind: "kept"; on: string; place?: never }
    | {
        kind: "given_back";
        note?: string;
        on: string;
        place:
          "outside_waitron" | { name: string; opening: "waiting" | "failed" | "unknown" | "done" };
      }
    | null;
  /** While it is waiting, how the corrective a No-show, Cancel or Refund… would file now goes,
   * decided as that filing decides; null when it is not waiting. */
  correctiveGoes: CorrectiveGoes | null;
  /** The bill that took it off, by its table's name as the bill's receipt names it (null when that
   * names none); null when no bill took it. What has gone back from it there is `refunded` in cash and
   * `refundedOutside` outside Waitron. */
  usedOn: {
    table: string | null;
    countsOnOpenBill?: true;
    refunded?: Decimal;
    refundedOutside?: Decimal;
  } | null;
}

/** A waiting payment as the person's confirmation named it. */
export interface ConfirmedAdvance {
  saleId: string;
  /** What is left of it, which the credit takes to zero. */
  amount: Decimal;
  /** Its current document's number. */
  invoiceNumber: string;
}

export interface CreditBookingAdvancesRequest {
  /** The payments to credit (a No-show or Cancel names every one the booking holds). */
  saleIds: readonly string[];
  /** The waiting payments the person confirmed, exactly; nothing is credited unless they match. */
  payments: readonly ConfirmedAdvance[];
  outcome: "kept" | "given_back";
  /** Drawer printer id or outside_waitron for a return. */
  place?: string;
  note?: string;
  /** The dashboard session whose person must hold `sale.rectify`. */
  authz: { managementSessionId: string };
  personId: string;
}

/** A booking's waiting payment Refund… gives back whole, as the person's confirmation named it. */
export interface GiveBackBookingAdvanceRequest {
  saleId: string;
  payment: ConfirmedAdvance;
  place: string;
  note?: string;
  /** The dashboard session whose person must hold `sale.rectify`. */
  authz: { managementSessionId: string };
  personId: string;
}

/** A payment `creditBookingAdvances` credited, by the corrective it filed. */
export interface CreditedAdvance {
  saleId: string;
  correctiveSaleId: string;
  /** The corrective's own invoice number, such as `R/7`. */
  invoiceNumber: string;
  /** An email of the corrective is on its way; false when none was sent or it could not go. */
  emailed: boolean;
}

/** Core's verbs for a payment a booking receives before its day. */
export interface BookingAdvanceServices {
  applySeatedAdvances(
    tx: Transaction,
    tabId: string,
    personId: string,
    saleIds: readonly string[],
  ): Promise<void>;
  /** Runs `fn` in a transaction whose issuance refusal is recorded as an incident once it rolls back. */
  withIssuance<T>(db: Database, fn: (tx: Transaction) => Promise<T>): Promise<T>;
  /** For the payments of a booking at `tableId`, or at none yet. */
  readBookingPaymentDelivery(
    tx: Transaction,
    tableId: string | null,
  ): Promise<BookingPaymentDelivery>;
  /**
   * Refuses `invoice_delivery.printer_invalid` or `invoice_delivery.email_unavailable`, filing
   * nothing, when `req.delivery` is not a way {@link readBookingPaymentDelivery} offers now.
   */
  issueBookingAdvance(
    tx: Transaction,
    req: IssueBookingAdvanceRequest,
  ): Promise<{ saleId: string }>;
  /** In `saleIds`' order. */
  describeAdvances(tx: Transaction, saleIds: readonly string[]): Promise<DescribedAdvance[]>;
  /**
   * Credits whole each of `saleIds` still waiting, recording `outcome`, once those are exactly
   * `payments`; refuses `booking.payments_changed` otherwise.
   */
  creditBookingAdvances(
    tx: Transaction,
    req: CreditBookingAdvancesRequest,
  ): Promise<CreditedAdvance[]>;
  /** Refuses `booking.payments_changed` while any of `saleIds` is waiting. */
  refuseWaitingAdvances(tx: Transaction, saleIds: readonly string[]): Promise<void>;
  /**
   * Gives back whole the payment `req.saleId` while it is waiting, once what is left of it is
   * `req.payment`; refuses `advance.not_waiting` when it is not waiting, and
   * `booking.payments_changed` when `req.payment` names another amount or document.
   */
  giveBackBookingAdvance(
    tx: Transaction,
    req: GiveBackBookingAdvanceRequest,
  ): Promise<CreditedAdvance[]>;
  emailBookingAdvance(
    tx: Transaction,
    saleId: string,
    req: { requestKey: string; personId: string; recipient: string },
  ): Promise<{ id: string | null; status: string }>;
}

/** A booking's payment a bill could take off: its advance sale and the booking as it is now. */
export interface WaitingBookingPayment {
  saleId: string;
  tables: { id: string | null; name: string }[];
  contactName: string;
  partySize: number;
  /** Venue-local `YYYY-MM-DD`. */
  bookingDate: string;
}

export interface BookingPayments {
  completeSeatedBill(tx: Transaction, billId: string): Promise<void>;
  /**
   * The payments of bookings dated the venue's day at `now` or the day before that are booked or
   * seated, whether or not a bill has taken them off since.
   */
  waiting(tx: Transaction, now: Date): Promise<WaitingBookingPayment[]>;
  /**
   * A bill has just taken `advanceSaleId` off: the booked or seated booking holding it is completed
   * once `stillWaiting` of its other payments' sale ids is false. Never refuses, since a refusal
   * would refuse the whole take-off.
   */
  usedOnBill(
    tx: Transaction,
    advanceSaleId: string,
    stillWaiting: (saleIds: readonly string[]) => Promise<boolean>,
  ): Promise<void>;
}

/** A booking as the Bookings page lists it, without its payments. */
export interface CustomerBooking {
  id: string;
  /** Venue-local `YYYY-MM-DD`. */
  bookingDate: string;
  /** Venue-local `HH:MM:SS`. */
  bookingTime: string;
  partySize: number;
  contactName: string;
  contactPhone: string | null;
  notes: string | null;
  tables: { id: string | null; name: string }[];
  /** The order its guests were seated on, null until then. */
  tabId: string | null;
  status:
    | "booked"
    | "seated"
    | "completed"
    | "no_show"
    | "cancelled"
    | "requested"
    | "declined"
    | "withdrawn"
    | "missed";
  source: "staff" | "online";
  email: string | null;
  language: string | null;
  /** Null when no answer is recorded; empty when the guest answered No. */
  allergens: AllergenCode[] | null;
}

/** Why staff had to answer a guest's request. */
export interface BookingAsk {
  /** Null when nobody had to. */
  asks: "partySize" | "notice" | "always" | null;
  /** The number behind `asks`: guests for partySize, hours for notice, else null. */
  asksLimit: number | null;
}

export type CustomerBookingPayment = DescribedAdvance;

export interface CustomerBookings {
  refreshBusinessDays(tx: Transaction, now: Date): Promise<void>;
  /**
   * The bookings whose guests were seated on exactly these orders, the earliest first. It checks no
   * permission and follows no link between orders.
   */
  read(tx: Transaction, orderIds: readonly string[]): Promise<(CustomerBooking & BookingAsk)[]>;
  /**
   * The bookings `ids` name, by their own id or by the id of a payment's sale, the earliest first,
   * and by each of `ids` that is such a sale, its booking's id. Any other id is ignored. It checks
   * no permission.
   */
  find(
    tx: Transaction,
    ids: readonly string[],
  ): Promise<{
    found: (CustomerBooking &
      BookingAsk & {
        departmentId: string;
        businessDay: string;
        chosenBy: "person" | "waitron";
        arrivesAt: string;
        untilAt: string;
        untilSet: boolean;
      })[];
    bookingOf: Map<string, string>;
  }>;
  /**
   * Those `ids` name, as {@link find} reads them, that are still booked for the venue day `from`
   * (`YYYY-MM-DD`) or later, the earliest first. It checks no permission.
   */
  upcoming(
    tx: Transaction,
    ids: readonly string[],
    from: string,
  ): Promise<(CustomerBooking & { departmentId: string })[]>;
  /** `bookings` in their order, each with its payments, as the Bookings page lists them. */
  withPayments<T extends { id: string }>(
    tx: Transaction,
    bookings: readonly T[],
    core: Pick<BookingAdvanceServices, "describeAdvances">,
  ): Promise<(T & { payments: CustomerBookingPayment[] })[]>;
  /**
   * Writes only the fields `change` gives. Refuses `booking.invalid_transition` unless the booking
   * is still booked, or is a guest's request and `change` names only its table. It checks no
   * permission.
   */
  change(
    tx: Transaction,
    id: string,
    change: {
      bookingDate?: string;
      /** `HH:MM`. */
      bookingTime?: string;
      partySize?: number;
      tableId?: string | null;
      move?: true;
    },
    checkLayout: BookingTableOffLayout,
    room: import("./booking-room.js").BookingRoom,
  ): Promise<void>;
  /**
   * Cancels a booking that is still booked, crediting nothing. Refuses `booking.invalid_transition`
   * for any other, and `booking.payments_changed` while a payment of it waits. It checks no
   * permission.
   */
  cancel(
    tx: Transaction,
    id: string,
    core: Pick<BookingAdvanceServices, "refuseWaitingAdvances">,
  ): Promise<void>;
}
