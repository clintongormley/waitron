import type { BookingRoom } from "@waitron/module";
import { departments, type Database, type Transaction } from "@waitron/db";
import { eq } from "drizzle-orm";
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

export type BookingSeed = typeof bookings.$inferInsert & { tableId?: string | null };

export async function seedBooking(tx: Transaction, { tableId, ...values }: BookingSeed) {
  const [row] = await tx.insert(bookings).values(values).returning({ id: bookings.id });
  const bookingId = row!.id;
  if (tableId) await tx.insert(bookingTables).values({ bookingId, tableId, position: 0 });
  return bookingId;
}
