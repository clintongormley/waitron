import type { Transaction } from "@waitron/db";
import type { CustomerBooking, CustomerBookings } from "@waitron/module";
import { sql } from "drizzle-orm";
import { ordersLeadingTo } from "./customer-search-visits.js";

/** Who an order is for. A part that is missing was not found, or may not be told: the two answers
 * are the same, so that nobody learns of a booking they may not see. */
export interface OrderGuest {
  booking?: Pick<
    CustomerBooking,
    "contactName" | "contactPhone" | "partySize" | "bookingDate" | "bookingTime" | "status"
  >;
  /** `takenOver` when it came with another bill, so this order's number is not the guest's. */
  collection?: { name: string; email: string; wantedAt: string; takenOver?: true };
}

/** The guests of an order the caller may already open: its own, else the earliest of those of the
 * bills merged into it or reopened as it. `bookings` is given only for somebody who holds the
 * bookings permission. */
export async function readOrderGuest(
  tx: Transaction,
  orderId: string,
  bookings: CustomerBookings | undefined,
): Promise<OrderGuest> {
  const orders = await tx.all<{
    id: string;
    name: string | null;
    email: string | null;
    wantedAt: string | null;
  }>(sql`select o.id, c.name, c.email, c.wanted_at as "wantedAt"
    from (${ordersLeadingTo(orderId)}) o left join collection_schedule c on c.order_id = o.id
    order by o.id = ${orderId} desc, c.wanted_at, o.id`);
  const collected = orders.find(({ wantedAt }) => wantedAt !== null);
  const booked = await bookings?.read(tx, { orderIds: orders.map(({ id }) => id) });
  const booking = booked?.find(({ tabId }) => tabId === orderId) ?? booked?.[0];
  return {
    ...(booking && {
      booking: {
        contactName: booking.contactName,
        contactPhone: booking.contactPhone,
        partySize: booking.partySize,
        bookingDate: booking.bookingDate,
        bookingTime: booking.bookingTime,
        status: booking.status,
      },
    }),
    ...(collected && {
      collection: {
        name: collected.name!,
        email: collected.email!,
        wantedAt: collected.wantedAt!,
        ...(collected.id !== orderId && { takenOver: true as const }),
      },
    }),
  };
}
