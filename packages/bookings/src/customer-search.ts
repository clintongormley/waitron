import { bookingAdvances } from "./schema/booking-advances.js";
import { saleReissues, tableExists } from "@waitron/db";
import { eq, inArray, sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { bookings } from "./schema/bookings.js";

export async function advanceBookings(tx: Transaction, saleIds: string[]) {
  if (!(await tableExists(tx, "booking_advances"))) return [];
  const documents = sql`(select value as sale_id from json_each(${JSON.stringify(saleIds)})) as documents`;
  return tx
    .select({
      saleId: sql<string>`documents.sale_id`,
      id: bookings.id,
      bookingDate: bookings.bookingDate,
      bookingTime: bookings.bookingTime,
      partySize: bookings.partySize,
      status: bookings.status,
    })
    .from(documents)
    .leftJoin(saleReissues, eq(saleReissues.invoiceSaleId, sql`documents.sale_id`))
    .innerJoin(
      bookingAdvances,
      eq(
        bookingAdvances.advanceSaleId,
        sql`coalesce(${saleReissues.originalSaleId}, documents.sale_id)`,
      ),
    )
    .innerJoin(bookings, eq(bookings.id, bookingAdvances.bookingId));
}

export async function customerBookings(tx: Transaction, ids: string[]) {
  return tx
    .select({
      id: bookings.id,
      bookingDate: bookings.bookingDate,
      bookingTime: bookings.bookingTime,
      partySize: bookings.partySize,
      contactName: bookings.contactName,
      contactPhone: bookings.contactPhone,
      staffNotes: bookings.notes,
      status: bookings.status,
    })
    .from(bookings)
    .where(inArray(bookings.id, ids));
}
