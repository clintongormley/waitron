import type { Transaction } from "@waitron/db";
import type { BookingAsk, CustomerBooking, CustomerBookings } from "@waitron/module";
import { sql } from "drizzle-orm";
import { ordersLeadingTo } from "./customer-search-visits.js";
import { idSet } from "./find-bill-transactions.js";
import { groupBy } from "./group-by.js";

/** Who an order is for. A part is missing when there is none or when the caller may not be told,
 * and the answer does not say which. */
export interface OrderGuest {
  booking?: Pick<
    CustomerBooking,
    "contactName" | "contactPhone" | "partySize" | "bookingDate" | "bookingTime" | "status"
  >;
  /** The other bookings of a bill joined from more than one booked party, the earliest first. */
  moreBookings?: NonNullable<OrderGuest["booking"]>[];
  /** `takenOver` when it came with another bill, so this order's number is not the guest's. */
  collection?: { name: string; email: string; wantedAt: string; takenOver?: true };
}

/** Everybody each order is for. `bookings` has the order's own first, then those of the bills merged
 * into it or reopened as it; `collection` is its own, else the earliest of theirs. The `bookings`
 * argument is given only for somebody who holds the bookings permission. */
export async function readOrderGuests(
  tx: Transaction,
  orderIds: readonly string[],
  bookings: CustomerBookings | undefined,
): Promise<
  Map<string, { bookings: (CustomerBooking & BookingAsk)[]; collection: OrderGuest["collection"] }>
> {
  const orders = await tx.all<{
    visit: string;
    id: string;
    name: string | null;
    email: string | null;
    wantedAt: string | null;
  }>(sql`select o.visit, o.id, c.name, c.email, c.wanted_at as "wantedAt"
    from (${ordersLeadingTo(idSet(orderIds))}) o left join collection_schedule c on c.order_id = o.id
    order by o.id = o.visit desc, c.wanted_at, o.id`);
  const byVisit = groupBy(orders, ({ visit }) => visit);
  const byId = groupBy(orders, ({ id }) => id);
  const booked = new Map<string, (CustomerBooking & BookingAsk)[]>(orderIds.map((id) => [id, []]));
  for (const booking of (await bookings?.read(tx, [...byId.keys()])) ?? [])
    for (const { visit } of byId.get(booking.tabId!)!) booked.get(visit)!.push(booking);
  return new Map(
    orderIds.map((orderId) => {
      const collected = byVisit.get(orderId)?.find(({ wantedAt }) => wantedAt !== null);
      const own = groupBy(booked.get(orderId)!, ({ tabId }) => tabId === orderId);
      return [
        orderId,
        {
          bookings: [true, false].flatMap((first) => own.get(first) ?? []),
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
  const [booking, ...more] = guests.bookings.map((each) => ({
    contactName: each.contactName,
    contactPhone: each.contactPhone,
    partySize: each.partySize,
    bookingDate: each.bookingDate,
    bookingTime: each.bookingTime,
    status: each.status,
  }));
  return {
    ...(booking && { booking }),
    ...(more.length > 0 && { moreBookings: more }),
    ...(guests.collection && { collection: guests.collection }),
  };
}
