import type { ModuleSearchSource } from "@waitron/module";

/** The notes are left out: they may hold health details, so they are shown but never searched. */
export const BOOKINGS_SEARCH_SOURCE: ModuleSearchSource = {
  table: "bookings",
  words: ["contact_name", "email"],
  phones: ["contact_phone"],
  order: "tab_id",
  places: { table: "booking_tables", row: "booking_id", place: "table_id" },
  department: "department_id",
  deposits: { table: "booking_advances", row: "booking_id", sale: "advance_sale_id" },
};
