import type { CustomerBooking } from "./booking-seats.js";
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
  ): Promise<Map<string, { reservedTime: string | null; nextDay?: true; reservationDue?: true }>>;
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
      movingId: string,
    ): Promise<{ destinationBookings: FloorDestinationBooking[]; movingTableIds: string[] }>;
    checkDestination(
      tx: Transaction,
      now: Date,
      tableId: string,
      time: string,
      movingId: string,
    ): Promise<void>;
    move(
      tx: Transaction,
      now: Date,
      move: FloorBookingMove,
      checkLayout?: BookingTableOffLayout,
    ): Promise<void>;
  };
  seating?: {
    reseat(
      tx: Transaction,
      billIds: string[],
      tableIds: string[],
      stillWaiting: (saleIds: string[]) => Promise<boolean>,
    ): Promise<void>;
    read(
      tx: Transaction,
      now: Date,
      tableId: string,
      waitingTotal?: (saleIds: readonly string[]) => Promise<string | undefined>,
      others?: readonly string[],
    ): Promise<(FloorSeatBooking & { tables?: CustomerBooking["tables"] }) | null>;
    open<T extends { tabId: string }>(
      tx: Transaction,
      now: Date,
      tableId: string,
      bookingId: string,
      seat: (
        party: { name: string; partySize: number },
        saleIds: readonly string[],
        tableIds: readonly string[],
      ) => Promise<T>,
    ): Promise<T>;
  };
}
