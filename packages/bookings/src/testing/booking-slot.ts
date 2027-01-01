import type { BookingRoom } from "@waitron/module";
import {
  departments,
  floorPlanPlacements,
  floorPlans,
  floorPlanSets,
  floorPlanTables,
  nowIso,
  seasons,
  type Database,
  type Transaction,
} from "@waitron/db";
import { readSeasons, seasonOn, weekdayOf } from "@waitron/venue-service";
import { eq } from "drizzle-orm";
import { saveSeasonPaint } from "../online/paint.js";
import { STANDARD_PROFILE, type BookingProfileInput } from "../online/profile.js";
import { createProfile } from "../online/profiles.js";
import { bookings, bookingTables } from "../schema/bookings.js";
import { usualStay } from "../stay.js";

export async function bookingSlot(
  db: Database | Transaction,
  bookingDate: string,
  bookingTime: string,
  room?: BookingRoom,
) {
  const [existing] = await db
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.isDefault, true));
  const department =
    existing ??
    (
      await db
        .insert(departments)
        .values({
          id: "booking-department",
          name: "Dining",
          tradingName: "Dining",
          isDefault: true,
        })
        .returning({ id: departments.id })
    )[0]!;
  const arrival = room
    ? (await room.arrival(db, { date: bookingDate, time: bookingTime }))!
    : { businessDay: bookingDate, instant: new Date(`${bookingDate}T${bookingTime}Z`) };
  return {
    departmentId: department.id,
    bookingDate,
    bookingTime,
    businessDay: arrival.businessDay,
    ...usualStay(arrival.instant),
  };
}

/** Paints the season's whole weekday of `businessDay`, one new profile for each "13:00-15:00". */
export async function paintDay(
  tx: Transaction,
  departmentId: string,
  businessDay: string,
  hours: Record<string, Partial<BookingProfileInput>>,
) {
  const blocks = [];
  for (const [range, profile] of Object.entries(hours)) {
    const [startsAt, endsAt] = range.split("-");
    const { id } = await createProfile(tx, departmentId, {
      ...STANDARD_PROFILE,
      name: range,
      ...profile,
    });
    blocks.push({ profileId: id, startsAt, endsAt });
  }
  if ((await readSeasons(tx)).length === 0)
    await tx.insert(seasons).values({ name: "All year", startsOn: "01-01" });
  const { id: seasonId } = seasonOn(await readSeasons(tx), businessDay)!;
  const days = [{ weekday: weekdayOf(businessDay), blocks }];
  await saveSeasonPaint(tx, departmentId, seasonId, days, new Date(`${businessDay}T12:00:00Z`));
}

export const keptFor = (keptMinutes: number): Partial<BookingProfileInput> => ({
  arrivals: { ...STANDARD_PROFILE.arrivals, keptMinutes },
});

export const sittings = (...times: string[]): Partial<BookingProfileInput> => ({
  arrivals: { kind: "sittings", times },
});

export type BookingSeed = typeof bookings.$inferInsert & { tableId?: string | null };

export async function seedBooking(tx: Transaction, { tableId, ...values }: BookingSeed) {
  const [row] = await tx.insert(bookings).values(values).returning({ id: bookings.id });
  const bookingId = row!.id;
  if (tableId) await tx.insert(bookingTables).values({ bookingId, tableId, position: 0 });
  return bookingId;
}

export async function offerArea(
  tx: Transaction,
  departmentId: string,
  zoneId: string,
  day: string,
) {
  const [set] = await tx.insert(floorPlanSets).values({ departmentId, name: "Dinner" }).returning();
  const [plan] = await tx
    .insert(floorPlans)
    .values({ zoneId, setId: set!.id, savedAt: nowIso() })
    .returning();
  const [table] = await tx
    .insert(floorPlanTables)
    .values({ zoneId, label: "12", seats: 4 })
    .returning();
  await tx.insert(floorPlanPlacements).values({
    planId: plan!.id,
    planTableId: table!.id,
    x: 0,
    y: 0,
    width: 4,
    height: 4,
    shape: "rect",
    rotation: 0,
  });
  await paintDay(tx, departmentId, day, { "13:00-23:30": { name: "Online" } });
}
