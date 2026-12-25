import type { Transaction } from "@waitron/db";
import { holds, type PersonAuthority } from "@waitron/identity";
import type {
  BookingAdvanceServices,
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
import { sql } from "drizzle-orm";
import {
  documentEmailsOf,
  documentsOf,
  foundCustomer,
  type FoundCustomer,
  type KnownPerson,
} from "./customer-find-api-names.js";
import type { CustomerSearchHits } from "./customer-search-list.js";
import { visitsOf } from "./customer-search-visits.js";
import { idSet } from "./find-bill-transactions.js";
import { readOrderGuests } from "./order-guest.js";
import {
  DEFAULT_ORDER_PAGE_SIZE,
  listOrders,
  orderScope,
  readOrderPlacing,
  type OrderListFilter,
  type OrderRow,
} from "./orders-list.js";

type FoundBooking = CustomerBooking & { payments: CustomerBookingPayment[] };

export interface FoundRow {
  /** `sale` is a receipt or invoice without an order. */
  kind: "order" | "sale" | "booking";
  id: string;
  /** `exact` by an order or invoice number typed in full. */
  part: "exact" | "coming" | "past";
  /** When the order was opened, or when an online order is collected; null for a booking, whose
   * `bookingDate` and `bookingTime` are the venue's own. */
  at: string | null;
  customer: FoundCustomer;
  /** Null for a booking. `online` when the order itself, not one merged into it, was made online. */
  order:
    | (Pick<
        OrderRow,
        "orderNumber" | "label" | "tables" | "counter" | "status" | "credited" | "total"
      > & { stillOwed: OrderRow["stillOwed"]; online: boolean })
    | null;
  /** The row itself, or the booking its order's guests were seated on. */
  booking: FoundBooking | null;
}

export interface FoundPage {
  rows: FoundRow[];
  total: number;
  page: number;
  pageSize: number;
  timeZone: string;
}

/** Where a visit stands: by order number, by invoice number, coming up, past. */
const PARTS = ["exact", "exact", "coming", "past"] as const;
const ENDED: readonly OrderRow["status"][] = ["cancelled", "voided"];

/** A booking's venue time as an instant, right but for the hour around a clock change. */
function instantOf({ bookingDate, bookingTime }: CustomerBooking, timeZone: string): number {
  const utc = new Date(`${bookingDate}T${bookingTime}Z`);
  return utc.getTime() - timeZoneOffsetMinutes(timeZone, utc) * 60_000;
}

export async function readFoundPage(
  tx: Transaction,
  deps: {
    /** Given only for somebody who holds the bookings permission. */
    bookings: CustomerBookings | undefined;
    core: Pick<BookingAdvanceServices, "describeAdvances">;
    authority: PersonAuthority;
    clock: BusinessDayClock;
    callingCode: string | undefined;
  },
  hits: CustomerSearchHits,
  text: string,
  page: number,
): Promise<FoundPage> {
  const { bookings, authority, clock } = deps;
  const { timeZone } = clock;
  const now = new Date();
  const today = localCalendarDate(now, timeZoneOffsetMinutes(timeZone, now));

  /** The rows that `ids` lead to: a payment leads to its booking, and a booking whose guests have
   * sat down to its order. */
  async function rowsOf(ids: readonly string[]) {
    const found = (await bookings?.find(tx, ids)) ?? [];
    const paid = new Set(found.flatMap(({ paymentSaleIds }) => paymentSaleIds));
    const seated = found.flatMap(({ tabId }) => tabId ?? []);
    const orders =
      seated.length === 0
        ? []
        : await tx.all<{ id: string }>(sql`${visitsOf(idSet(seated), idSet([]))}`);
    return {
      waiting: found.filter(({ tabId }) => tabId === null),
      ids: new Set([...ids.filter((id) => !paid.has(id)), ...orders.map(({ id }) => id)]),
    };
  }

  const found = await rowsOf(hits.withoutAmount);
  const byNumber = await rowsOf(hits.invoiceNumber);
  const numbered = [
    new Set(hits.orderNumber),
    new Set([...byNumber.ids, ...byNumber.waiting.map(({ id }) => id)]),
  ];
  const placeOf = (id: string, coming: boolean) => {
    const exact = numbered.findIndex((ids) => ids.has(id));
    return exact === -1 ? (coming ? 2 : 3) : exact;
  };
  const filter: OrderListFilter = {
    status: "all",
    dates: "any",
    credited: false,
    limit: DEFAULT_ORDER_PAGE_SIZE,
    scope: orderScope(authority, clock),
  };
  const placed = [
    ...(await readOrderPlacing(tx, { ...filter, ids: [...found.ids] })).map((order) => {
      const at = order.wantedAt ?? order.at;
      const coming =
        order.wantedAt !== null &&
        order.cancelledAt === null &&
        !ENDED.includes(order.status) &&
        Date.parse(order.wantedAt) > now.getTime();
      return { id: order.id, at, time: Date.parse(at), place: placeOf(order.id, coming) };
    }),
    ...found.waiting.map((booking) => ({
      id: booking.id,
      at: null,
      time: instantOf(booking, timeZone),
      place: placeOf(booking.id, booking.status === "booked" && booking.bookingDate >= today),
    })),
  ].sort(
    (a, b) =>
      a.place - b.place ||
      (a.place === 2 ? a.time - b.time : b.time - a.time) ||
      (a.id < b.id ? -1 : 1),
  );
  const shown = placed.slice(page * DEFAULT_ORDER_PAGE_SIZE, (page + 1) * DEFAULT_ORDER_PAGE_SIZE);

  const waiting = new Map(found.waiting.map((booking) => [booking.id, booking]));
  const orderIds = shown.map(({ id }) => id).filter((id) => !waiting.has(id));
  const { rows: listed } = await listOrders(tx, { ...filter, ids: orderIds });
  const orders = new Map(listed.map((row) => [row.id, row]));
  const guests = await readOrderGuests(tx, orderIds, bookings);
  const documents = await documentsOf(tx, orderIds);
  const emails = holds(authority, "report.export") ? await documentEmailsOf(tx, orderIds) : [];
  const booked = [
    ...shown.flatMap(({ id }) => waiting.get(id) ?? []),
    ...[...guests.values()].flatMap((guest) => guest.bookings),
  ];
  const paid = new Map(
    ((await bookings?.withPayments(tx, booked, deps.core)) ?? []).map((row) => [row.id, row]),
  );

  const question = searchQuestion(text, deps.callingCode);
  const rows = shown.map(({ id, at, place }): FoundRow => {
    const order = orders.get(id);
    const guest = guests.get(id);
    const own = documents.filter(({ visit }) => visit === id);
    const seen = (order ? (guest?.bookings ?? []) : [waiting.get(id)!]).map((booking) =>
      paid.get(booking.id)!,
    );
    const ofBookings = seen.map((booking) => ({
      name: booking.contactName,
      phone: booking.contactPhone,
      booking,
    }));
    const known: (KnownPerson & { booking?: FoundBooking })[] = [
      ...ofBookings,
      ...(guest?.collection ? [guest.collection] : []),
      ...own.filter(({ tax }) => tax !== null).map(({ name, tax }) => ({ name, tax })),
      ...emails.filter(({ visit }) => visit === id).map(({ email }) => ({ name: null, email })),
      ...(bookings && order?.partyName ? [{ name: order.partyName }] : []),
    ];
    const { customer, person } = foundCustomer(
      known,
      {
        order: order?.orderNumber ?? null,
        invoices: order
          ? own.map(({ number }) => number)
          : seen.flatMap(({ payments }) => payments.map(({ invoiceNumber }) => invoiceNumber)),
      },
      question,
      deps.callingCode,
    );
    return {
      kind: order === undefined ? "booking" : order.kind === "bill" ? "order" : "sale",
      id,
      part: PARTS[place]!,
      at,
      customer,
      order:
        order === undefined
          ? null
          : {
              orderNumber: order.orderNumber,
              label: order.label,
              tables: order.tables,
              counter: order.counter,
              status: order.status,
              credited: order.credited,
              total: order.total,
              stillOwed: order.stillOwed,
              online: guest?.collection !== undefined && !guest.collection.takenOver,
            },
      booking: ofBookings.find((one) => one === person)?.booking ?? seen[0] ?? null,
    };
  });
  return { rows, total: placed.length, page, pageSize: DEFAULT_ORDER_PAGE_SIZE, timeZone };
}
