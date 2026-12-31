import { sql } from "drizzle-orm";
import { check, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  count,
  departments,
  id,
  newId,
  seasons,
  specialDayDates,
  table,
  timeOfDay,
} from "@waitron/db";
import { bookingProfiles } from "./booking-profiles.js";

const STEP = (column: unknown) => sql`substr(${column}, 4, 2) in ('00', '15', '30', '45')`;

/** One department's painted day: a season's weekday OR a special day's date. A date's row without
 *  blocks takes no online bookings; without a row it follows the season. */
export const bookingPaintDays = table(
  "booking_paint_days",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    departmentId: id("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
    seasonId: id("season_id").references(() => seasons.id, { onDelete: "cascade" }),
    weekday: count("weekday"), // 0 = Sunday, as weekdayOf
    specialDayDateId: id("special_day_date_id").references(() => specialDayDates.id, {
      onDelete: "cascade",
    }),
  },
  (t) => [
    check(
      "booking_paint_days_one_day_ck",
      sql`(${t.seasonId} is null) <> (${t.specialDayDateId} is null) and (${t.seasonId} is null) = (${t.weekday} is null)`,
    ),
    check(
      "booking_paint_days_weekday_ck",
      sql`${t.weekday} is null or ${t.weekday} between 0 and 6`,
    ),
    uniqueIndex("booking_paint_days_season_key")
      .on(t.departmentId, t.seasonId, t.weekday)
      .where(sql`${t.seasonId} is not null`),
    uniqueIndex("booking_paint_days_date_key")
      .on(t.departmentId, t.specialDayDateId)
      .where(sql`${t.specialDayDateId} is not null`),
  ],
);

export const bookingPaintBlocks = table(
  "booking_paint_blocks",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    dayId: id("day_id")
      .notNull()
      .references(() => bookingPaintDays.id, { onDelete: "cascade" }),
    profileId: id("profile_id")
      .notNull()
      .references(() => bookingProfiles.id, { onDelete: "restrict" }),
    startsAt: timeOfDay("starts_at").notNull(),
    endsAt: timeOfDay("ends_at").notNull(),
  },
  (t) => [
    check("booking_paint_blocks_step_ck", sql`${STEP(t.startsAt)} and ${STEP(t.endsAt)}`),
    index("booking_paint_blocks_day_idx").on(t.dayId, t.startsAt),
  ],
);
