import type { Transaction } from "@waitron/db";

export interface BookingRoom {
  /** A skipped minute has no arrival. A repeated minute means its first occurrence. */
  arrival(
    tx: Transaction,
    at: { date: string; time: string },
  ): Promise<{ instant: Date; businessDay: string } | null>;
}
