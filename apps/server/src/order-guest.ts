import type { Transaction } from "@waitron/db";
import type { CustomerBooking, CustomerBookings } from "@waitron/module";
import { sql } from "drizzle-orm";
import { ordersLeadingTo } from "./customer-search-visits.js";
import { idSet } from "./find-bill-transactions.js";

type GuestBooking = Pick<
  CustomerBooking,
  "contactName" | "contactPhone" | "partySize" | "bookingDate" | "bookingTime" | "status"
>;

const guestBooking = (booking: CustomerBooking): GuestBooking => ({
  contactName: booking.contactName,
  contactPhone: booking.contactPhone,
  partySize: booking.partySize,
  bookingDate: booking.bookingDate,
  bookingTime: booking.bookingTime,
  status: booking.status,
});

/** Who an order is for. A part is missing when there is none or when the caller may not be told,
 * and the answer does not say which. */
export interface OrderGuest {
  booking?: GuestBooking;
  /** The other bookings of a bill joined from more than one booked party, the earliest first. */
  moreBookings?: GuestBooking[];
  /** `takenOver` when it came with another bill, so this order's number is not the guest's. */
  collection?: { name: string; email: string; wantedAt: string; takenOver?: true };
}

/** Everybody `orders` are for, by order: its own guests, then the earliest of those of the bills
 * merged into it or reopened as it. `bookings` is given only for somebody who holds the bookings
 * permission. */
export async function readOrderGuests(
  tx: Transaction,
  orderIds: readonly string[],
  bookings: CustomerBookings | undefined,
): Promise<Map<string, { bookings: CustomerBooking[]; collection: OrderGuest["collection"] }>> {
  const orders = await tx.all<{
    visit: string;
    id: string;
    name: string | null;
    email: string | null;
    wantedAt: string | null;
  }>(sql`select o.visit, o.id, c.name, c.email, c.wanted_at as "wantedAt"
    from (${ordersLeadingTo(idSet(orderIds))}) o left join collection_schedule c on c.order_id = o.id
    order by o.id = o.visit desc, c.wanted_at, o.id`);
  const booked = (await bookings?.read(tx, [...new Set(orders.map(({ id }) => id))])) ?? [];
  return new Map(
    orderIds.map((orderId) => {
      const leading = orders.filter(({ visit }) => visit === orderId);
      const collected = leading.find(({ wantedAt }) => wantedAt !== null);
      const own = booked.filter(({ tabId }) => tabId === orderId);
      const others = booked.filter(
        ({ tabId }) => tabId !== orderId && leading.some(({ id }) => id === tabId),
      );
      return [
        orderId,
        {
          bookings: [...own, ...others],
          collection: collected && {
            name: collected.name!,
            email: collected.email!,
            wantedAt: collected.wantedAt!,
            ...(collected.id !== orderId && { takenOver: true as const }),
          },
        },
      ];
    }),
  );
}

/** {@link readOrderGuests} for one order the caller may already open. */
export async function readOrderGuest(
  tx: Transaction,
  orderId: string,
  bookings: CustomerBookings | undefined,
): Promise<OrderGuest> {
  const guests = (await readOrderGuests(tx, [orderId], bookings)).get(orderId)!;
  const [booking, ...more] = guests.bookings.map(guestBooking);
  return {
    ...(booking && { booking }),
    ...(more.length > 0 && { moreBookings: more }),
    ...(guests.collection && { collection: guests.collection }),
  };
}
