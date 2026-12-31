import type { Transaction } from "@waitron/db";

export interface BookingRoom {
  /** A skipped minute has no arrival. A repeated minute means its first occurrence. */
  arrival(
    tx: Transaction,
    at: { date: string; time: string },
  ): Promise<{ instant: Date; businessDay: string } | null>;
  /** The department's zones that `read` leaves out at `at` because they are closed then. */
  closedZones(
    tx: Transaction,
    ask: { departmentId: string; at: Date },
  ): Promise<readonly { id: string; name: string }[]>;
  read(
    tx: Transaction,
    ask: { departmentId: string; now: Date; arrivals: ReadonlyMap<string, Date> },
  ): Promise<{
    layoutOf: ReadonlyMap<string, string>;
    layouts: ReadonlyMap<string, RoomLayoutRead>;
    inUse: readonly { tableIds: readonly string[]; since: Date; bookingId: string | null }[];
  }>;
  day(
    tx: Transaction,
    ask: { departmentId: string; businessDay: string },
  ): Promise<{
    periods: readonly { name: string; startsAt: Date; endsAt: Date; zones: readonly RoomZone[] }[];
    zones: readonly RoomZone[];
  }>;
}
type RoomZone = {
  id: string;
  name: string;
  tables: readonly { ids: readonly string[]; name: string; seats: number | null }[];
};
export interface RoomLayoutRead {
  tables: readonly {
    id: string;
    zoneId: string;
    order: number;
    moveable: boolean;
    seats: number;
    lostPerSide: number;
    beside: { across: readonly string[]; down: readonly string[] };
  }[];
  units: readonly { tableIds: readonly string[]; zoneId: string; seats: number; order: number }[];
}
