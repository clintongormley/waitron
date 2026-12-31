import type { Period } from "./timeline-layout.js";
import type { BookingRoom } from "@waitron/module";
import type { BusinessDayBounds } from "@waitron/shared";
import type { LiveData } from "@waitron/dashboard-kit";
import type {
  DashboardBookingPayment,
  DashboardCustomerBooking,
  DashboardRequest,
} from "@waitron/dashboard-kit";
import type {
  InvoiceRecipient,
  WtInvoiceRecipientFields,
} from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";

// Local copies of the server's JSON shapes: importing the server barrel would pull `@waitron/db` and
// Node builtins into the browser bundle.

export type BookingPayment = DashboardBookingPayment;

export type Booking = DashboardCustomerBooking & {
  departmentId?: string;
  businessDay?: string;
  arrivesAt?: string;
  untilAt?: string;
  seatDay?: BusinessDayBounds;
  diary?: {
    department: string;
    period: string | null;
    periodStart?: string;
    timeZone: string;
  };
};

/** A waiting payment as a No-show, Cancel or Refund… confirmation named it. */
export interface ConfirmedPayment {
  saleId: string;
  amount: string;
  invoiceNumber: string;
}

/** A No-show's, Cancel's or Refund…'s answer: each payment it credited, and whether an email of
 * its corrective is on its way. */
export interface CloseAnswer {
  /** Each corrective it filed, by the payment it corrects, with its own invoice number. */
  correctives: { saleId: string; invoiceNumber: string; emailed: boolean }[];
}

/** How a payment's receipt or full invoice reaches the guest, as staff chose it. */
export type PaymentDelivery =
  { medium: "print"; printerId: string } | { medium: "email"; recipient: string };

/** The printers one kind of document may be printed on, by name. */
export interface DocumentPrinters {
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

/** The ways a payment's document can go now. */
export interface PaymentDeliveryWays {
  drawers: { id: string; name: string }[];
  receipt: DocumentPrinters;
  invoice: DocumentPrinters;
  emailAvailable: boolean;
}

export interface BookingPaymentInput {
  place: string;
  note?: string;
  /** Two decimals, such as `1000.00`. */
  amount: string;
  /** `YYYY-MM-DD`. */
  receivedOn: string;
  invoice: { kind: "ticket" } | { kind: "full"; recipient: InvoiceRecipient };
  /** Absent or null: no way was chosen, refused while {@link PaymentDeliveryWays} offers one for
   * the document. */
  delivery?: PaymentDelivery | null;
  /** One per opening of Record a payment, so a retry records the payment once. */
  submissionId: string;
}

/** `createdBy` is absent: the server sets it from the session. */
export interface BookingInput {
  bookingDate: string;
  bookingTime: string;
  partySize: number;
  contactName: string;
  contactPhone?: string | null;
  notes?: string | null;
  departmentId?: string;
  tableId?: string | null;
}

export interface BookingPatch {
  bookingDate?: string;
  bookingTime?: string;
  partySize?: number;
  contactName?: string;
  contactPhone?: string | null;
  notes?: string | null;
  departmentId?: string;
  tableId?: string | null;
}

export interface DashboardTable {
  id: string;
  label: string;
  zoneId: string;
  department?: { id: string; name: string };
  planTableId: string | null;
  createdAt: string;
  /** Deleted from the floor plan: it can be booked for this business day only. */
  onlyOn?: string;
  /** A party sits at it now. */
  inUse?: true;
}

export type AddressLookup = NonNullable<WtInvoiceRecipientFields["lookupAddress"]>;
export type AddressLookupOperation = Parameters<AddressLookup>[0];
export type AddressLookupReply = Awaited<ReturnType<AddressLookup>>;

export interface TablesDay {
  bookings: Booking[];
  timeZone: string;
  rooms: {
    id: string;
    name: string;
    zones: Awaited<ReturnType<BookingRoom["day"]>>["zones"];
    periods: (Period & { zones: Awaited<ReturnType<BookingRoom["day"]>>["zones"] })[];
  }[];
}

export class BookingApi {
  readonly #request: DashboardRequest;

  constructor(
    request: DashboardRequest,
    readonly liveData?: LiveData,
    private readonly passive = false,
  ) {
    this.#request = request;
  }

  get background(): BookingApi {
    return new BookingApi(this.#request, this.liveData, true);
  }

  listBookings(date: string, calendar = false): Promise<Booking[]> {
    return this.#request<Booking[]>(
      `/management-api/bookings?date=${date}${calendar ? "&calendar=true" : ""}`,
      "GET",
      undefined,
      {
        passive: this.passive,
      },
    );
  }

  tablesDay(date: string): Promise<TablesDay> {
    return this.#request<TablesDay>(
      `/management-api/bookings?date=${date}&view=tables`,
      "GET",
      undefined,
      {
        passive: this.passive,
      },
    );
  }

  readBooking(id: string): Promise<Booking> {
    return this.#request<Booking>(`/management-api/bookings/${id}`, "GET", undefined, {
      passive: this.passive,
    });
  }

  createBooking(input: BookingInput): Promise<{ id: string }> {
    return this.#request<{ id: string }>("/management-api/bookings", "POST", input);
  }

  updateBooking(id: string, patch: BookingPatch): Promise<void> {
    return this.#request<void>(`/management-api/bookings/${id}`, "PATCH", patch);
  }

  seatBooking(id: string, req: { tableId?: string } = {}): Promise<{ tabId: string }> {
    return this.#request<{ tabId: string }>(`/management-api/bookings/${id}/seat`, "POST", req);
  }

  /** `payments` are those the confirmation named, `[]` when it asked nothing; `deposit` goes with
   * any it named. */
  cancelBooking(
    id: string,
    req: {
      payments: ConfirmedPayment[];
      deposit?: "keep" | "give_back";
      place?: string;
      note?: string;
    },
  ): Promise<CloseAnswer> {
    return this.#request<CloseAnswer>(`/management-api/bookings/${id}/cancel`, "POST", req);
  }

  /** As {@link cancelBooking}. */
  markNoShow(
    id: string,
    req: {
      payments: ConfirmedPayment[];
      deposit?: "keep" | "give_back";
      place?: string;
      note?: string;
    },
  ): Promise<CloseAnswer> {
    return this.#request<CloseAnswer>(`/management-api/bookings/${id}/no-show`, "POST", req);
  }

  /** Gives the whole of what is left of one waiting payment back, as the confirmation
   * showed it. */
  refundBookingPayment(
    id: string,
    saleId: string,
    req: { amount: string; invoiceNumber: string; place: string; note?: string },
  ): Promise<CloseAnswer> {
    return this.#request<CloseAnswer>(
      `/management-api/bookings/${id}/payments/${saleId}/give-back`,
      "POST",
      req,
    );
  }

  completeBooking(id: string): Promise<void> {
    return this.#request<void>(`/management-api/bookings/${id}/complete`, "POST");
  }

  readPaymentDelivery(id: string): Promise<PaymentDeliveryWays> {
    return this.#request<PaymentDeliveryWays>(
      `/management-api/bookings/${id}/payment-delivery`,
      "GET",
      undefined,
      { passive: this.passive },
    );
  }

  recordBookingPayment(id: string, input: BookingPaymentInput): Promise<{ saleId: string }> {
    return this.#request<{ saleId: string }>(
      `/management-api/bookings/${id}/payments`,
      "POST",
      input,
    );
  }

  emailBookingPayment(
    id: string,
    saleId: string,
    recipient: string,
    requestKey: string,
  ): Promise<{ id: string | null; status: string }> {
    return this.#request(
      `/management-api/bookings/${id}/payments/${saleId}/invoice-deliveries`,
      "POST",
      { recipient, requestKey },
    );
  }

  /** The venue settings' route, open to `venue.configure`. */
  addressLookup(operation: AddressLookupOperation): Promise<AddressLookupReply> {
    return this.#request<AddressLookupReply>("/management-api/address-lookup", "POST", operation);
  }

  /** Core's route, not a booking one: the venue's active tables, by label. */
  listTables(): Promise<DashboardTable[]> {
    return this.#request<DashboardTable[]>("/management-api/tables", "GET", undefined, {
      passive: this.passive,
    });
  }
}
