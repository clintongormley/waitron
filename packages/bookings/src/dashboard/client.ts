import type { Period } from "./timeline-layout.js";
import type { BookingRoom } from "@waitron/module";
import type { BusinessDayBounds } from "@waitron/shared";
import type { LiveData } from "@waitron/dashboard-kit";
import type {
  DashboardBookingPayment,
  DashboardCustomerBooking,
  DashboardRequest,
} from "@waitron/dashboard-kit";
import type { TableBooking } from "@waitron/ui/src/booking-payment-line.js";
import type { AllergenCode } from "@waitron/shared";
import type {
  InvoiceRecipient,
  WtInvoiceRecipientFields,
} from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";

// Local copies of the server's JSON shapes: importing the server barrel would pull `@waitron/db` and
// Node builtins into the browser bundle.

export type BookingPayment = DashboardBookingPayment;

export type Booking = DashboardCustomerBooking & {
  departmentId?: string;
  chosenBy?: "person" | "waitron";
  /** The zone Waitron keeps to when it chooses. */
  wantedZoneId?: string | null;
  businessDay?: string;
  arrivesAt?: string;
  untilAt?: string;
  /** The table is kept for the rest of the service, so people are shown no end. */
  openEnded?: boolean;
  /** Whether staff set the end. */
  untilSet?: boolean;
  seatDay?: BusinessDayBounds;
  emailFailed?: true;
  source?: "staff" | "online";
  email?: string | null;
  language?: string | null;
  /** Null: nobody asked. Empty: the guest answered No. */
  allergens?: AllergenCode[] | null;
  diary?: {
    department: string;
    period: string | null;
    periodStart?: string;
    timeZone: string;
    /** The sitting it stands with, "20:30"; null where it has none. */
    sitting?: string | null;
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
  email?: string | null;
  language?: string | null;
  /** Null: nobody asked. Empty: the guest answered No. */
  allergens?: AllergenCode[] | null;
  departmentId?: string;
  /** Absent while the box works it out; null does the same. */
  until?: string | null;
  /** The arrival time `until` was set for, when the booking now arrives at another. */
  untilFor?: string;
  /** Null: Waitron chooses. */
  tables?: string[] | null;
  zoneId?: string | null;
}

export interface BookingPatch {
  bookingDate?: string;
  bookingTime?: string;
  partySize?: number;
  contactName?: string;
  contactPhone?: string | null;
  notes?: string | null;
  email?: string | null;
  language?: string | null;
  allergens?: AllergenCode[] | null;
  departmentId?: string;
  /** Absent: the box keeps the saved end or works it out. Null: staff emptied the end they had set. */
  until?: string | null;
  untilFor?: string;
  /** Null: Waitron chooses. */
  tables?: string[] | null;
  zoneId?: string | null;
}

/** A booking as the window holds it. With `bookingId` an absent field is as saved. Without
 * `partySize` the answer names no tables for the booking: only the end, what is closed, and what the
 * date and time mean. */
export type BookingPreviewInput = Pick<BookingInput, "bookingDate" | "bookingTime"> &
  Partial<
    Pick<BookingInput, "partySize" | "until" | "untilFor" | "departmentId" | "tables" | "zoneId">
  > & {
    bookingId?: string;
  };

export interface NamedTable {
  id: string;
  name: string;
}

export type RoomProblem =
  | {
      kind: "taken";
      tableName: string;
      from: string;
      until: string | null;
      /** Null: a party without a booking is at the table. */
      guestName: string | null;
      free: NamedTable[];
    }
  | {
      kind: "none";
      party: number;
      time: string;
      /** The zones searched; null when that is every zone with tables. */
      zones: string[] | null;
    };

/** What saving the booking would do to the room now. */
export interface BookingPreview {
  tables: NamedTable[];
  until: string | null;
  /** A set end that no longer fits the arrival, so `until` is the usual one. */
  lostUntil: string | null;
  problem: RoomProblem | null;
  alsoBooked: TableBooking[];
  /** The tables in zones closed at the arrival, on today's floor or not. */
  closedTables: string[];
  /** The day whose evening the arrival belongs to, null when it is the date typed. */
  evening: string | null;
  /** Whether the arrival is over. */
  past: boolean;
}

export interface DashboardTable {
  id: string;
  label: string;
  zoneId: string;
  zone?: string;
  /** Waitron chooses no table in a `counter` zone. */
  orderStart?: "table" | "counter";
  seats?: number | null;
  department?: { id: string; name: string };
  planTableId: string | null;
  createdAt: string;
  /** Deleted from the floor plan: it can be booked for this business day only. */
  onlyOn?: string;
  /** The local time `onlyOn` starts. */
  dayStart?: string;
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

/** A department that takes online bookings, and whether they are paused for today. */
export interface OnlineBookingPause {
  departmentId: string;
  department: string;
  paused: boolean;
}

export interface WaitingRequest {
  id: string;
  departmentId: string;
  businessDay: string;
  asks: "notice" | "partySize" | "always";
  createdAt: string;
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

  listBookings(date: string): Promise<Booking[]> {
    return this.#request<Booking[]>(`/management-api/bookings?date=${date}`, "GET", undefined, {
      passive: this.passive,
    });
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

  /** Only the departments that take online bookings, in the venue's order. */
  listRequests(): Promise<WaitingRequest[]> {
    return this.#request("/management-api/bookings/requests", "GET", undefined, {
      passive: this.passive,
    });
  }

  answerRequest(
    { id, departmentId }: WaitingRequest,
    action: "accept" | "decline",
    message?: string,
  ): Promise<void> {
    return this.#request(`/management-api/bookings/${id}/${action}`, "POST", {
      departmentId,
      message,
    });
  }

  listPauses(): Promise<OnlineBookingPause[]> {
    return this.#request<OnlineBookingPause[]>(
      "/management-api/bookings/pauses",
      "GET",
      undefined,
      { passive: this.passive },
    );
  }

  setPause(departmentId: string, paused: boolean): Promise<{ enabled: boolean; paused: boolean }> {
    return this.#request(`/management-api/bookings/departments/${departmentId}/pause`, "POST", {
      paused,
    });
  }

  readBooking(id: string): Promise<Booking> {
    return this.#request<Booking>(`/management-api/bookings/${id}`, "GET", undefined, {
      passive: this.passive,
    });
  }

  previewBooking(input: BookingPreviewInput): Promise<BookingPreview> {
    return this.#request<BookingPreview>("/management-api/bookings/preview", "POST", input);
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
