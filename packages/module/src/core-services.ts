import type { Transaction } from "@waitron/db";
import type { FloorDeletion, FloorPlanSets } from "./module.js";

/**
 * The core verbs a module's routes need but cannot import — a module never depends on `apps/server`.
 * Boot implements it with the venue's config bound in, so a verb never takes the config.
 */
export interface CoreServices {
  /** Seats a party at a free table: opens its party record, its first table and its tab. */
  seatTable(
    tx: Transaction,
    req: { tableId: string; guestCount: number | null; operatorId: string },
  ): Promise<{ tabId: string; partyId: string }>;
  floorDeletion: FloorDeletion;
  floorPlanSets: FloorPlanSets;
  bookingFloorLayouts?: (
    tx: Transaction,
    slots: readonly FloorBookingSlot[],
  ) => Promise<readonly ({ groupLabel: string | null } | undefined)[]>;
}

export interface FloorBookingSlot {
  tableId: string;
  date: string;
  time: string;
}

export interface FloorBooking extends FloorBookingSlot {
  guestName: string;
  tableName: string;
}

export interface ScheduledFloorLayout {
  setId: string;
  setName: string;
  at: Date;
  startsAt: Date | null;
}
