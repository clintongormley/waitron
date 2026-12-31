import { appendOnly, classify, type ClassifiedTable } from "@waitron/sync-enrolment";

const STATE = "manager configuration / live service; copied to a standby, never drained back";
const LEDGER = "what happened, keyed by the writing node";

/**
 * A standby must hold the bookings to keep serving the floor, but a returned box's stale reservations
 * must not travel back over the new primary's.
 */
export const BOOKINGS_CLASSIFICATION: readonly ClassifiedTable[] = [
  classify("bookings", "state", STATE),
  classify("booking_tables", "state", STATE),
  appendOnly("booking_advances", "ledger", LEDGER),
  classify("booking_profiles", "state", STATE),
  classify("booking_paint_days", "state", STATE),
  classify("booking_paint_blocks", "state", STATE),
];
import type { ChangeSource } from "@waitron/shared";

export const BOOKINGS_CHANGE_SOURCES: readonly ChangeSource[] = [
  {
    table: "bookings",
    type: "bookings",
    related: [{ type: "working_orders", column: "tab_id" }],
  },
  {
    table: "booking_tables",
    type: "bookings",
    related: [{ type: "dining_tables", column: "table_id" }],
  },
  { table: "booking_advances", type: "booking_advances" },
  { table: "booking_profiles", type: "booking_profiles" },
  { table: "booking_paint_days", type: "booking_paint_days" },
  { table: "booking_paint_blocks", type: "booking_paint_blocks" },
];
