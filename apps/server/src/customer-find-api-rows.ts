import { HOLDS_TABLES } from "@waitron/bookings";
import { formatInvoiceNumber } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import { holds, type PersonAuthority } from "@waitron/identity";
import type {
  BookingAdvanceServices,
  BookingAsk,
  CustomerBooking,
  CustomerBookingPayment,
  CustomerBookings,
} from "@waitron/module";
import {
  localCalendarDate,
  searchQuestion,
  timeZoneOffsetMinutes,
  type BusinessDayClock,
} from "@waitron/shared";
import { localTimeOccurrences, offsetMinutes } from "@waitron/venue-service";
import { sql } from "drizzle-orm";
import { chosenCustomer, documentsOf, type KnownPerson } from "./customer-find-api-names.js";
import type { CustomerSearchHits } from "./customer-search-list.js";
import { visitsOf } from "./customer-search-visits.js";
import { idSet } from "./find-bill-transactions.js";
import { groupBy } from "./group-by.js";
import { readOrderGuests, type OrderGuest } from "./order-guest.js";
import {
  DEFAULT_ORDER_PAGE_SIZE,
  listOrders,
  orderScope,
  readOrderPlacing,
  type OrderListFilter,
  type OrderRow,
} from "./orders-list.js";

type FoundBooking = CustomerBooking & BookingAsk & { payments: CustomerBookingPayment[] };

/** What the page shows of a booking. */
type ShownBooking = Pick<
  FoundBooking,
  | "id"
  | "bookingDate"
  | "bookingTime"
  | "partySize"
  | "contactName"
  | "contactPhone"
  | "notes"
  | "tables"
  | "tabId"
  | "status"
  | "payments"
>;

export interface FoundRow {
  id: string;
  /** `exact` by an order or invoice number typed in full. */
  part: "exact" | "coming" | "past";
  coming: boolean;
  /** When the order was opened, an online order is collected or a booking's guests come. */
  at: string;
  customer: KnownPerson;
  /** Whom a copy of this row is for: null when it shows no more than a number. */
  person: KnownPerson | null;
  /** Null for a booking. `online` when the order itself, not one merged into it, was made online. */
  order:
    | (Pick<
        OrderRow,
        "orderNumber" | "label" | "tables" | "counter" | "status" | "credited" | "total"
      > & { online: boolean })
    | null;
  /** The row itself, or the booking its order's guests were seated on. */
  booking: ShownBooking | null;
}

export interface FoundPage {
  rows: FoundRow[];
  more: boolean;
  timeZone: string;
}

export const MOST_PAGES = 100;

/** Where a visit stands: by order number, by invoice number, coming up, past. */
const PARTS = ["exact", "exact", "coming", "past"] as const;

/** A booking's venue time as an instant: the first of a time a clock change repeats, and one that
 * it skips by the offset before the change. */
function instantOf({ bookingDate, bookingTime }: CustomerBooking, timeZone: string): Date {
  const utc = Date.parse(`${bookingDate}T${bookingTime}Z`);
  const [first] = localTimeOccurrences(bookingDate, bookingTime, timeZone);
  return first ?? new Date(utc - offsetMinutes(utc - 86_400_000, timeZone) * 60_000);
}

const shownBooking = (booking: FoundBooking): ShownBooking => ({
  id: booking.id,
  bookingDate: booking.bookingDate,
  bookingTime: booking.bookingTime,
  partySize: booking.partySize,
  contactName: booking.contactName,
  contactPhone: booking.contactPhone,
  notes: booking.notes,
  tables: booking.tables,
  tabId: booking.tabId,
  status: booking.status,
  payments: booking.payments,
});

/** Somebody a visit names, with the record that does: neither for an email or the name staff gave. */
export interface VisitPerson extends KnownPerson {
  booking?: FoundBooking;
  saleId?: string;
  invoice?: string;
}

export interface VisitPeople {
  bookings: FoundBooking[];
  collection: OrderGuest["collection"];
  /** In the order a row prefers them. */
  people: VisitPerson[];
  /** Its own number and those of its documents. */
  numbers: string[];
}

export interface VisitDeps {
  /** Given only for somebody who holds the bookings permission. */
  bookings: CustomerBookings | undefined;
  core: Pick<BookingAdvanceServices, "describeAdvances">;
  authority: PersonAuthority;
}

/** Everybody each of `visits`, an order or a booking whose guests have not sat down, names to this
 * person. */
export async function readVisitPeople(
  tx: Transaction,
  { bookings, core, authority }: VisitDeps,
  visits: readonly {
    id: string;
    order?: Pick<OrderRow, "orderNumber" | "partyName">;
    waiting?: CustomerBooking & BookingAsk;
  }[],
): Promise<Map<string, VisitPeople>> {
  const orderIds = visits.flatMap(({ id, waiting }) => (waiting ? [] : id));
  const guests = await readOrderGuests(tx, orderIds, bookings);
  const seesEmails = holds(authority, "report.export");
  const booked = visits.flatMap(({ id, waiting }) => waiting ?? guests.get(id)!.bookings);
  const paid = new Map(
    (await bookings?.withPayments(tx, booked, core))?.map((row) => [row.id, row]),
  );
  // An invoice with no order is only for whoever may see reports.
  const paidFor = (seen: readonly FoundBooking[]) =>
    (holds(authority, "report.view") ? seen : []).flatMap(({ payments }) =>
      payments.flatMap(({ saleId, documentSaleId }) => [saleId, documentSaleId]),
    );
  const documents = groupBy(
    await documentsOf(tx, [...orderIds, ...paidFor([...paid.values()])]),
    ({ visit }) => visit,
  );
  return new Map(
    visits.map(({ id, order, waiting }) => {
      const { bookings: seated, collection } = guests.get(id) ?? {
        bookings: [waiting!],
        collection: undefined,
      };
      const seen = seated.map((booking) => paid.get(booking.id)!);
      const own = [id, ...new Set(paidFor(seen))].flatMap((each) => documents.get(each) ?? []);
      const people: VisitPerson[] = [
        ...seen.map((each) => ({
          name: each.contactName,
          detail: each.contactPhone,
          booking: each,
        })),
        ...(collection ? [{ name: collection.name, detail: collection.email }] : []),
        ...own.flatMap(({ name, tax, saleId, code, number }) =>
          tax === null
            ? []
            : { name, detail: tax, saleId: saleId!, invoice: formatInvoiceNumber(code!, number) },
        ),
        ...(bookings && order?.partyName ? [{ name: order.partyName, detail: null }] : []),
        ...own.flatMap(({ email }) => (email && seesEmails ? { name: null, detail: email } : [])),
      ];
      const numbers = [
        order?.orderNumber?.toString() ?? [],
        own.flatMap(({ code, number }) => (code === null ? [] : formatInvoiceNumber(code, number))),
        seen.flatMap(({ payments }) => payments.map(({ invoiceNumber }) => invoiceNumber)),
      ].flat();
      return [id, { bookings: seen, collection, people, numbers }];
    }),
  );
}

export async function readFound(
  tx: Transaction,
  deps: VisitDeps & { clock: BusinessDayClock; callingCode: string | undefined },
  hits: CustomerSearchHits,
  text: string,
  pages: number,
): Promise<FoundPage> {
  const { bookings, authority, clock } = deps;
  const { timeZone } = clock;
  const now = new Date();
  const today = localCalendarDate(now, timeZoneOffsetMinutes(timeZone, now));

  /** The rows that `ids` lead to: a payment leads to its booking, and a booking whose guests have
   * sat down to its order, unless `ids` holds that already. */
  async function rowsOf(ids: readonly string[]) {
    if (ids.length === 0) return { waiting: [], ids };
    const { found, bookingOf } = (await bookings?.find(tx, ids)) ?? { found: [] };
    const named = new Set(ids);
    const seated = found.flatMap(({ tabId }) => (tabId && !named.has(tabId) ? tabId : []));
    const orders = await tx.all<{ id: string }>(sql`${visitsOf(idSet(seated), idSet([]))}`);
    return {
      waiting: found.filter(({ tabId }) => tabId === null),
      ids: [...ids.filter((id) => !bookingOf?.has(id)), ...orders.map(({ id }) => id)],
    };
  }

  const found = await rowsOf(hits.withoutAmount);
  const byNumber = await rowsOf(hits.invoiceNumber);
  const numbered = [
    new Set(hits.orderNumber),
    new Set([...byNumber.ids, ...byNumber.waiting.map(({ id }) => id)]),
  ];
  const placedAt = (id: string, at: Date, coming: boolean) => {
    const place = [...numbered.map((ids) => ids.has(id)), coming, true].indexOf(true);
    return { id, at: at.toISOString(), coming, time: at.getTime(), place };
  };
  const limit = pages * DEFAULT_ORDER_PAGE_SIZE;
  const filter: OrderListFilter = {
    status: "all",
    dates: "any",
    credited: false,
    limit,
    scope: orderScope(authority, clock),
  };
  const placed = [
    ...(await readOrderPlacing(tx, { ...filter, ids: found.ids })).map((order) => {
      const coming =
        order.wantedAt !== null &&
        order.cancelledAt === null &&
        !["cancelled", "voided"].includes(order.status) &&
        Date.parse(order.wantedAt) > now.getTime();
      return placedAt(order.id, new Date(order.wantedAt ?? order.at), coming);
    }),
    ...found.waiting.map((booking) => {
      const coming =
        HOLDS_TABLES.some((status) => status === booking.status) && booking.bookingDate >= today;
      return placedAt(booking.id, instantOf(booking, timeZone), coming);
    }),
  ].sort(
    (a, b) =>
      a.place - b.place ||
      (a.place === 2 ? a.time - b.time : b.time - a.time) ||
      (a.id < b.id ? -1 : 1),
  );
  const shown = placed.slice(0, limit);

  const waiting = new Map(found.waiting.map((booking) => [booking.id, booking]));
  const orderIds = shown.map(({ id }) => id).filter((id) => !waiting.has(id));
  const { rows: listed } = await listOrders(tx, {
    ...filter,
    ids: orderIds,
    displayOrderTotal: true,
  });
  const orders = new Map(listed.map((row) => [row.id, row]));
  const visits = await readVisitPeople(
    tx,
    deps,
    shown.map(({ id }) => ({ id, order: orders.get(id), waiting: waiting.get(id) })),
  );

  const question = searchQuestion(text, deps.callingCode);
  const rows = shown.map(({ id, at, coming, place }): FoundRow => {
    const order = orders.get(id);
    const { bookings: seen, collection, people, numbers } = visits.get(id)!;
    const { customer, person } = chosenCustomer(people, numbers, question, deps.callingCode);
    const booking = person?.booking ?? seen[0];
    return {
      id,
      part: PARTS[place]!,
      coming,
      at,
      customer,
      person: person ? { name: person.name, detail: person.detail } : null,
      order: order
        ? {
            orderNumber: order.orderNumber,
            label: order.label,
            tables: order.tables,
            counter: order.counter,
            status: order.status,
            credited: order.credited,
            total: order.total,
            online: collection !== undefined && !collection.takenOver,
          }
        : null,
      booking: booking ? shownBooking(booking) : null,
    };
  });
  return { rows, more: pages < MOST_PAGES && placed.length > limit, timeZone };
}
