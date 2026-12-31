import { sql } from "drizzle-orm";
import { check, foreignKey, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  count,
  departments,
  enumCheck,
  enumType,
  id,
  json,
  jsonShapeCheck,
  label,
  newId,
  table,
} from "@waitron/db";
import { CALENDAR_COLOURS } from "@waitron/shared";
import type { BookingProfile } from "../online/profile.js";

const calendarColour = enumType(CALENDAR_COLOURS);

/** A department with no row here reads as having the standard profile: `../online/profiles.ts`. */
export const bookingProfiles = table(
  "booking_profiles",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    departmentId: id("department_id").notNull(),
    name: label("name").notNull(),
    colour: calendarColour("colour").notNull(),
    arrivals: json<BookingProfile["arrivals"]>("arrivals").notNull(),
    largestParty: count("largest_party"),
    zones: json<NonNullable<BookingProfile["zones"]>>("zones"),
    accept: json<BookingProfile["accept"]>("accept").notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.departmentId],
      foreignColumns: [departments.id],
      name: "booking_profiles_department_fk",
    }),
    uniqueIndex("booking_profiles_department_name_key").on(t.departmentId, t.name),
    check("booking_profiles_name_ck", sql`trim(${t.name}) <> ''`),
    check("booking_profiles_colour_ck", enumCheck(t.colour)),
    check("booking_profiles_arrivals_ck", jsonShapeCheck(t.arrivals, "object")),
    check("booking_profiles_largest_party_ck", sql`${t.largestParty} between 1 and 20`),
    check("booking_profiles_zones_ck", jsonShapeCheck(t.zones, "array")),
    check("booking_profiles_accept_ck", jsonShapeCheck(t.accept, "object")),
  ],
);
