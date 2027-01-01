import type { BookingRoom } from "./booking-room.js";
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
  /**
   * One entry per requested table, with a venue-local HH:MM or null. `late` says the time its
   * department holds a table for is over.
   */
  annotate(
    tx: Transaction,
    now: Date,
    tableIds: string[],
  ): Promise<
    Map<string, { reservedTime: string | null; nextDay?: true; reservationDue?: true; late?: true }>
  >;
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
    /**
     * The bookings on `tableIds`, 2 hours away or more, that a walk-in seated there `now` would
     * still be sitting for, and whether each would still move to another table by itself if they
     * sat down 5 minutes later. Read only.
     */
    walkInReach(
      tx: Transaction,
      room: BookingRoom,
      ask: { departmentId: string; now: Date; tableIds: readonly string[] },
    ): Promise<ReadonlyMap<string, "moves" | "stays">>;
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
