import { sql } from "drizzle-orm";
import { check, foreignKey, index, unique } from "drizzle-orm/sqlite-core";
import {
  count,
  day,
  departments,
  diningTables,
  floorZones,
  enumCheck,
  enumType,
  flag,
  id,
  json,
  jsonShapeCheck,
  label,
  newId,
  nowIso,
  table,
  timeOfDay,
  tsString,
  workingOrders,
  persons,
} from "@waitron/db";
import type { AllergenCode } from "@waitron/shared";

/**
 * `booked` on creation; `seated` when a tab is opened; then terminal `completed` / `no_show` /
 * `cancelled`. A booking is cancelled, never deleted — but nothing in the database refuses a
 * delete; this module simply has no delete verb.
 */
export const bookingStatus = enumType([
  "booked",
  "seated",
  "completed",
  "no_show",
  "cancelled",
  "requested",
  "declined",
  "withdrawn",
  "missed",
]);

/**
 * A booking is a future wall-clock intention, so `booking_date` and `booking_time` are venue-local,
 * never a UTC instant. Both are plain text that refuses nothing: `storedTime` in `../bookings.ts`
 * picks the one stored spelling of a time, and `routes.ts`'s `TIME_HHMM` refuses a malformed one.
 */
export const bookings = table(
  "bookings",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    departmentId: id("department_id").notNull(),
    businessDay: day("business_day").notNull(),
    arrivesAt: tsString("arrives_at").notNull(),
    untilAt: tsString("until_at").notNull(),
    // A person set the end, even where it equals the usual one.
    untilSet: flag("until_set").notNull().default(false),
    bookingDate: day("booking_date").notNull(),
    bookingTime: timeOfDay("booking_time").notNull(),
    partySize: count("party_size").notNull(),
    contactName: label("contact_name").notNull(),
    // Free text: there is no customer entity.
    contactPhone: label("contact_phone"),
    notes: label("notes"),
    chosenBy: enumType(["person", "waitron"])("chosen_by").notNull().default("person"),
    wantedZoneId: id("wanted_zone_id"),
    // Set on seat.
    tabId: id("tab_id"),
    status: bookingStatus("status").notNull().default("booked"),
    source: enumType(["staff", "online"])("source").notNull().default("staff"),
    email: label("email"),
    language: label("language"),
    // Null: no answer recorded. Empty: the guest answered No.
    allergens: json<AllergenCode[]>("allergens"),
    openEnded: flag("open_ended").notNull().default(false),
    // Why staff must answer the guest's request; null when nobody had to.
    asks: enumType(["partySize", "notice", "always"])("asks"),
    // Guests for partySize, hours for notice.
    asksLimit: count("asks_limit"),
    answeredBy: id("answered_by"),
    createdBy: id("created_by"),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    foreignKey({
      columns: [t.departmentId],
      foreignColumns: [departments.id],
      name: "bookings_department_fk",
    }),
    foreignKey({
      columns: [t.createdBy],
      foreignColumns: [persons.id],
      name: "bookings_created_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.answeredBy],
      foreignColumns: [persons.id],
      name: "bookings_answered_by_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.wantedZoneId],
      foreignColumns: [floorZones.id],
      name: "bookings_wanted_zone_fk",
    }),
    foreignKey({
      columns: [t.tabId],
      foreignColumns: [workingOrders.id],
      name: "bookings_tab_fk",
    }),
    index("bookings_date_idx").on(t.businessDay, t.arrivesAt, t.id),
    index("bookings_status_date_time_idx").on(t.status, t.bookingDate, t.bookingTime),
    check("bookings_chosen_by_ck", enumCheck(t.chosenBy)),
    check("bookings_party_size_ck", sql`${t.partySize} > 0`),
    check("bookings_status_ck", enumCheck(t.status)),
    check("bookings_source_ck", enumCheck(t.source)),
    check("bookings_allergens_ck", jsonShapeCheck(t.allergens, "array")),
    check("bookings_asks_ck", enumCheck(t.asks)),
    check(
      "bookings_asks_limit_ck",
      sql`(${t.asksLimit} is not null) = (${t.asks} is not null and ${t.asks} in ('partySize', 'notice'))`,
    ),
    check("bookings_created_by_ck", sql`${t.source} = 'online' or ${t.createdBy} is not null`),
  ],
);

export const bookingTables = table(
  "booking_tables",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    bookingId: id("booking_id").notNull(),
    tableId: id("table_id"),
    tableLabel: label("table_label"),
    position: count("position").notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.bookingId],
      foreignColumns: [bookings.id],
      name: "booking_tables_booking_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.tableId],
      foreignColumns: [diningTables.id],
      name: "booking_tables_table_fk",
    }),
    unique("booking_tables_booking_table_key").on(t.bookingId, t.tableId),
    index("booking_tables_table_idx").on(t.tableId),
  ],
);
