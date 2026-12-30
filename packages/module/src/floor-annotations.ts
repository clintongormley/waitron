import type { Decimal } from "@waitron/shared";
import type { Transaction } from "@waitron/db";

export type BookingTableOffLayout = (
  tx: Transaction,
  slot: { tableId: string; date: string; time: string },
) => Promise<string | undefined>;

export interface FloorSeatBooking {
  id: string;
  time: string;
  name: string;
  partySize: number;
  note: string | null;
  paid?: string;
}

export interface FloorBookingChoice extends FloorSeatBooking {
  phone: string | null;
  tableId: string | null;
  tableLabel: string | null;
}

export type FloorMoveBooking = Omit<FloorSeatBooking, "note" | "paid">;

export type FloorDestinationBooking = Omit<FloorMoveBooking, "id"> & { tableId: string };

export interface FloorBookingMove {
  id: string;
  sourceId: string;
  targetId: string;
  time: string;
  takeOff?: boolean;
}

export interface FloorAnnotator {
  /** One entry per requested table, with a venue-local HH:MM or null. */
  annotate(
    tx: Transaction,
    now: Date,
    tableIds: string[],
  ): Promise<Map<string, { reservedTime: string | null; reservationDue?: true }>>;
  relocation?: {
    read(
      tx: Transaction,
      now: Date,
      tableId: string,
      time: string,
      takeOffBookingId?: string,
    ): Promise<FloorMoveBooking | null>;
    destinationBookings(
      tx: Transaction,
      now: Date,
      tableIds: readonly string[],
    ): Promise<FloorDestinationBooking[]>;
    checkDestination(tx: Transaction, now: Date, tableId: string, time: string): Promise<void>;
    move(
      tx: Transaction,
      now: Date,
      move: FloorBookingMove,
      checkLayout?: BookingTableOffLayout,
    ): Promise<void>;
  };
  seating?: {
    choices(
      tx: Transaction,
      now: Date,
      scope: ReadonlySet<string> | null,
      waiting: (saleIds: string[]) => Promise<ReadonlyMap<string, Decimal>>,
    ): Promise<FloorBookingChoice[]>;
    read(
      tx: Transaction,
      now: Date,
      tableId: string,
      waitingTotal?: (
        saleIds: readonly string[],
        bookingDate: string,
        bookingTime: string,
      ) => Promise<string | undefined>,
    ): Promise<FloorSeatBooking | null>;
    open<T extends { tabId: string }>(
      tx: Transaction,
      now: Date,
      tableId: string,
      bookingId: string,
      seat: (party: { name: string; partySize: number }, saleIds: readonly string[]) => Promise<T>,
      fromTableId?: string | null,
    ): Promise<T>;
  };
}
