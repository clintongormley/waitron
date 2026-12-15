import type { Database, Transaction } from "@waitron/db";
import type { Decimal } from "@waitron/shared";

/** A full invoice's customer as a request names it; core checks every field. */
export interface InvoiceRecipientInput {
  taxId: string;
  identifierType?: string;
  identifierCountryCode?: string;
  legalName: string;
  address: string;
  countryCode: string;
}

export interface IssueBookingAdvanceRequest {
  bookingId: string;
  tableId: string | null;
  amount: Decimal;
  /** The venue day the money arrived, `YYYY-MM-DD`. */
  receivedOn: string;
  bookingDate: string;
  partySize: number;
  invoice: { kind: "ticket" } | { kind: "full"; recipient: InvoiceRecipientInput };
  operatorId: string;
}

export interface DescribedAdvance {
  saleId: string;
  documentSaleId: string;
  /** The current document's number: a ticket made a full invoice reads as that invoice. */
  invoiceNumber: string;
  issuedOn: string;
  total: Decimal;
  kind: "ticket" | "full";
}

/** Core's verbs for a payment a booking receives before its day. */
export interface BookingAdvanceServices {
  /** Runs `fn` in a transaction whose issuance refusal is recorded as an incident once it rolls back. */
  withIssuance<T>(db: Database, fn: (tx: Transaction) => Promise<T>): Promise<T>;
  issueBookingAdvance(
    tx: Transaction,
    req: IssueBookingAdvanceRequest,
  ): Promise<{ saleId: string }>;
  /** In `saleIds`' order. */
  describeAdvances(tx: Transaction, saleIds: readonly string[]): Promise<DescribedAdvance[]>;
  emailBookingAdvance(
    tx: Transaction,
    saleId: string,
    req: { requestKey: string; personId: string; recipient: string },
  ): Promise<{ id: string | null; status: string }>;
}

/** A booking's payment a bill could take off: its advance sale and the booking as it is now. */
export interface WaitingBookingPayment {
  saleId: string;
  tableId: string | null;
  contactName: string;
  partySize: number;
  /** Venue-local `YYYY-MM-DD`. */
  bookingDate: string;
}

/**
 * The payments of bookings dated the venue's day at `now` or the day before that are booked or
 * seated, whether or not a bill has taken them off since.
 */
export interface BookingPayments {
  waiting(tx: Transaction, now: Date): Promise<WaitingBookingPayment[]>;
}
