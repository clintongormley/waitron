import { foreignKey, index, unique } from "drizzle-orm/sqlite-core";
import { id, label, newId, nowIso, persons, sales, table, tsString } from "@waitron/db";
import { bookings } from "./bookings.js";

/** A payment issued against a booking before its day: one row per advance sale, and one per
 * dashboard submission, so a retried Record a payment answers its first row. `fingerprint` is a
 * digest of the request, so a reused submission id with other content is refused. */
export const bookingAdvances = table(
  "booking_advances",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    bookingId: id("booking_id").notNull(),
    advanceSaleId: id("advance_sale_id").notNull(),
    recordedBy: id("recorded_by").notNull(),
    submissionId: id("submission_id").notNull(),
    fingerprint: label("fingerprint").notNull(),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    foreignKey({
      columns: [t.bookingId],
      foreignColumns: [bookings.id],
      name: "booking_advances_booking_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.advanceSaleId],
      foreignColumns: [sales.id],
      name: "booking_advances_advance_sale_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.recordedBy],
      foreignColumns: [persons.id],
      name: "booking_advances_recorded_by_fk",
    }).onDelete("restrict"),
    unique("booking_advances_advance_sale_key").on(t.advanceSaleId),
    unique("booking_advances_submission_key").on(t.submissionId),
    index("booking_advances_booking_idx").on(t.bookingId),
  ],
);
