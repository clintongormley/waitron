export const QUERY_DEPENDENCIES = {
  bookings: [
    "bookings",
    "dining_tables",
    "booking_advances",
    "bill_advances",
    "advance_outcomes",
    "sale_reissues",
    "refunds",
    "print_jobs",
    "settings.venue_printers",
    "printers",
  ],
  tables: ["dining_tables", "dining_tables.today", "floor_zones"],
} as const;
