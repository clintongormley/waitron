import type { Database, Transaction } from "@waitron/db";
import type { Logger } from "@waitron/server-kit";
import type { AllergenCode } from "@waitron/shared";
import type { BookingRoom } from "./booking-room.js";
import type { BookingAdvanceServices, BookingAsk, CustomerBooking } from "./booking-seats.js";

/** A booking as its guest reads it: never their phone, email, allergens or note, nor a table. */
export interface GuestBooking {
  status: CustomerBooking["status"];
  name: string;
  party: number;
  /** The area the guest chose; null for anywhere. */
  zone: { id: string; name: string } | null;
  /** The evening the booking belongs to; after midnight, the day before `date`. */
  businessDay: string;
  date: string;
  /** `HH:MM`. */
  time: string;
  /** `HH:MM`; null when the table is kept for the rest of the service. */
  until: string | null;
  open_ended: boolean;
  arrivesAt: string;
  untilAt: string | null;
  /** Null when the booking can't be changed now. */
  changeUntil: string | null;
  canCancel: boolean;
  /** A payment staff could still keep or give back. */
  hasPayment: boolean;
  part: "afternoon" | "evening";
  /** How long the table waits for a late guest. */
  lateMinutes: number;
  /** Where the booking opens: its department's address, or the first one's where that has none. */
  address: string;
  /** The department the booking is for, also where `address` is another's. */
  department: string;
}

export interface GuestTimeAsk {
  departmentId: string;
  party: number;
  zoneId: string | null;
  date: string;
  /** `HH:MM`. */
  time: string;
  /** The booking being changed, which does not stand in its own way. */
  changing?: string;
}

export interface OfferedBookingTime extends BookingAsk {
  date: string;
  time: string;
  businessDay: string;
  /** The areas with a table for the party. */
  zoneIds: readonly string[];
  /** The booking being changed can keep its own tables. */
  stays: boolean;
  /** `HH:MM`; null for the rest of the service. */
  until: string | null;
  /** When the table is free again, also when `until` is null. */
  untilAt: Date;
}

export type BookingRefusal = "full" | "too_many" | "too_late" | "not_open" | "off" | "paused";

/** Staff would have to accept it, which the guest has not agreed to. */
export interface AsksStaff {
  asksStaff: BookingAsk;
}

/** An offer that staff must accept comes with its `asks`, also for a booking being changed. */
export type CheckOffer = (
  tx: Transaction,
  room: BookingRoom,
  ask: GuestTimeAsk,
  now: Date,
) => Promise<OfferedBookingTime | BookingRefusal>;

export interface GuestDetails {
  name: string;
  phone: string;
  email: string;
  /** Empty when the guest answered No. */
  allergens: AllergenCode[];
  note: string | null;
  language: string;
}

/** What the public addresses do with one booking. The caller has checked the guest's key. */
export interface BookingGuestSaves {
  /** Null for no such booking; "erased" when it holds no email. */
  link(tx: Transaction, id: string): Promise<{ businessDay: string } | "erased" | null>;
  /** Null while no department has an address for bookings. `departmentId` is for the caller, not
   * for the guest. */
  read(
    tx: Transaction,
    id: string,
    now: Date,
    core: Pick<BookingAdvanceServices, "describeAdvances">,
  ): Promise<(GuestBooking & { departmentId: string }) | null>;
  /** The department with this address, also while it takes no bookings. */
  departmentAt(tx: Transaction, address: string): Promise<string | null>;
  checkOffer: CheckOffer;
  /** For a time that is full: up to four others that day, the nearest, in the area asked for; and
   * the other areas free at that time, none when the guest asked for anywhere. */
  alternatives(
    tx: Transaction,
    room: BookingRoom,
    ask: GuestTimeAsk,
    now: Date,
  ): Promise<{ times: Time[]; zones: { id: string; name: string }[] }>;
  /** Cancels a booking and withdraws a request; one already cancelled or withdrawn stays as it is.
   * After `freed`, the caller runs {@link arrange} once this has committed. */
  cancel(tx: Transaction, id: string, now: Date): Promise<{ freed: boolean } | "not_cancellable">;
  /** A refusal leaves nothing stored, also when the caller's transaction goes on. Only a `kind` of
   * "request" is stored as a request, and it is booked at once where nobody has to accept it. */
  book(
    tx: Transaction,
    ask: Omit<GuestTimeAsk, "changing"> & { kind: "booking" | "request"; guest: GuestDetails },
    offer: CheckOffer,
    room: BookingRoom,
    now: Date,
  ): Promise<{ id: string } | AsksStaff | BookingRefusal>;
  /** Saves the booking as asked, in one transaction with the rooms of its old and new day; one
   * already as asked stays as it is. After `changed`, the caller runs {@link arrange} once this has
   * committed. A refusal leaves the booking and its tables as they were. */
  change(
    tx: Transaction,
    id: string,
    ask: Omit<GuestTimeAsk, "changing" | "departmentId">,
    offer: CheckOffer,
    room: BookingRoom,
    now: Date,
  ): Promise<{ changed: boolean } | AsksStaff | BookingRefusal | "not_changeable">;
  /** Puts the room of the booking's day in order, in a transaction of its own. A failure is logged,
   * never thrown. */
  arrange(db: Database, room: BookingRoom, id: string, log: Logger): Promise<void>;
}

export interface BookingRead {
  kind: "page" | "place" | "days" | "times";
  address?: string;
  language?: string;
  party?: number;
  zone?: string;
  day?: string;
  from?: string;
  to?: string;
  /** The booking being changed, by a key the caller has checked. */
  changing?: string;
}
export interface Place {
  venue: { name: string; phone: string | null; address: string | null; timeZone: string };
  languages: readonly string[];
  departments: readonly {
    name: string;
    address: string;
    today: string;
    nextForTwo: { date: string; time: string } | null;
  }[];
  otherOffers: boolean;
  state: "on" | "paused" | "off";
  message: string;
  privacyNoticeUrl?: string;
  zones: readonly { id: string; name: string }[];
  largestParty: number;
  lateMinutes: number;
  today: string;
  furthest: string;
  next: { at: string; from: string; to: string } | null;
}
export interface Time {
  businessDay: string;
  date: string;
  time: string;
  zoneIds: readonly string[];
  until: string | null;
  open_ended: boolean;
  asks: "partySize" | "notice" | "always" | null;
  asksLimit: number | null;
  sitting: boolean;
  part: "afternoon" | "evening";
  period: string;
}
export type Days = Readonly<
  Record<`${number}-${number}-${number}`, "open" | "full" | "closed" | "too_many">
>;

export type BookingGuests = (
  tx: Transaction,
  room: BookingRoom,
  now: Date,
  ask: BookingRead,
  content: import("@waitron/shared").ContentLanguages,
) => Promise<
  | (Omit<Place, "venue" | "languages" | "otherOffers" | "privacyNoticeUrl"> & {
      departmentId: string;
    })
  | Days
  | readonly Time[]
  | null
>;
