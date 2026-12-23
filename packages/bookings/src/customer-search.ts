import { inArray } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { bookings } from "./schema/bookings.js";

export async function customerBookings(tx: Transaction, ids: string[]) {
  return tx
    .select({
      id: bookings.id,
      bookingDate: bookings.bookingDate,
      bookingTime: bookings.bookingTime,
      partySize: bookings.partySize,
      contactName: bookings.contactName,
      contactPhone: bookings.contactPhone,
      status: bookings.status,
    })
    .from(bookings)
    .where(inArray(bookings.id, ids));
}
