import { normaliseInvoiceTaxId } from "@waitron/country-packs";
import type { Transaction } from "@waitron/db";
import { holds, type PersonAuthority } from "@waitron/identity";
import type { BookingAdvanceServices, CustomerBooking, CustomerBookings } from "@waitron/module";
import {
  AppError,
  centsToDecimal,
  foldForSearch,
  searchPhone,
  type BusinessDayClock,
} from "@waitron/shared";
import { sql } from "drizzle-orm";
import { refundsOfPayments } from "./closed-bill-money.js";
import { salesOfVisits } from "./customer-search-visits.js";
import { idSet, scopeRelation } from "./find-bill-transactions.js";
import { groupBy } from "./group-by.js";
import { readInvoiceCustomerSales, type InvoiceCustomerSale } from "./invoice-customer-data.js";
import { readOrderGuests } from "./order-guest.js";
import { listOrders, orderScope } from "./orders-list.js";
import "./errors.js";

/** One place a visit names somebody. Two that share a key are the same person. */
interface Mention {
  visit: string;
  keys: string[];
  name: string | null;
}

const emailKey = (email: string) => `email:${email.trim().toLowerCase()}`;

function taxKey({ taxId, identifierType, identifierCountryCode }: InvoiceCustomerSale): string {
  return identifierType === undefined
    ? `tax:${normaliseInvoiceTaxId(taxId)}`
    : `tax:${JSON.stringify([identifierType, identifierCountryCode, taxId])}`;
}

/** The keys of whoever the ticked visits are for: somebody a visit names alone. A visit that names
 * two people says nothing about which of them asked, so by itself it settles neither. */
function settledKeys(mentions: readonly Mention[]): Set<string> {
  let people: Set<string>[] = [];
  for (const { keys } of mentions) {
    const same = people.filter((person) => keys.some((key) => person.has(key)));
    const joined = new Set([...keys, ...same.flatMap((person) => [...person])]);
    people = [...people.filter((person) => !same.includes(person)), joined];
  }
  const personOf = ({ keys }: Mention) => people.find((person) => person.has(keys[0]!))!;
  const alone = [...groupBy(mentions, ({ visit }) => visit).values()].flatMap((named) => {
    const [only, ...others] = new Set(named.map(personOf));
    return others.length === 0 ? [...only!] : [];
  });
  return new Set(alone);
}

/** The documents of each of `roots`, an order or a booking payment's receipt. */
function documentsOf(tx: Transaction, roots: readonly string[]) {
  return tx.all<{ root: string; id: string }>(sql`${scopeRelation(
    sql`(${salesOfVisits(idSet(roots))})`,
  )}
    select distinct coalesce(so.order_id, g.source_sale_id) as root, g.sale_id as id
    from invoice_scope g left join scope_orders so on so.sale_id = g.sale_id
    where coalesce(so.order_id, g.source_sale_id) in ${idSet(roots)}`);
}

/** Every address each of `saleIds` was emailed to, or was to be. */
function addressesOf(tx: Transaction, saleIds: readonly string[]) {
  return tx.all<{ saleId: string; email: string; original: number }>(sql`
    select sale_id as "saleId", recipient as email,
      max(designation = 'original' and not made_by_retry) as original
    from invoice_deliveries where medium = 'email' and sale_id in ${idSet(saleIds)}
    group by sale_id, recipient`);
}

/** The payments on `orderIds` with an address for the receipt, and what was given back of each. */
async function emailedPayments(tx: Transaction, orderIds: readonly string[]) {
  const rows = tx.all<{
    id: string;
    orderId: string;
    email: string;
    online: number;
    amount: number | null;
    at: string | null;
    state: string | null;
  }>(sql`select b.id, b.working_order_id as "orderId", b.receipt_email as email,
      b.source = 'customer' and p.id is not null as online, p.amount, p.created_at as at, p.state
    from bill_payments b left join payments p on p.bill_payment_id = b.id
    where b.receipt_email is not null and b.working_order_id in ${idSet(orderIds)}
    order by b.created_at, b.id`);
  const refunds = groupBy(
    await refundsOfPayments(
      tx,
      rows.map(({ id }) => id),
    ),
    ({ paymentId }) => paymentId,
  );
  return rows.map((row) => ({
    ...row,
    refunded: (refunds.get(row.id) ?? [])
      .filter(({ state }) => state === "completed")
      .reduce((sum, { appliedAmount, tipAmount }) => sum + appliedAmount + tipAmount, 0),
  }));
}

/**
 * What the visits `ids` hold about the person they are for, and nothing about anybody else they
 * name. Refuses `invoice_customer.not_found` unless every id is a visit Find a customer gives this
 * person now, and `invoice_customer.person_unclear` when no visit names one person alone.
 */
export async function readCustomerCopy(
  tx: Transaction,
  deps: {
    bookings: CustomerBookings | undefined;
    core: Pick<BookingAdvanceServices, "describeAdvances">;
    authority: PersonAuthority;
    clock: BusinessDayClock;
  },
  ids: readonly string[],
) {
  const bookingsModule = holds(deps.authority, "booking.manage") ? deps.bookings : undefined;
  const wanted = new Set(ids);
  const { rows: orders } = await listOrders(tx, {
    status: "all",
    dates: "any",
    credited: false,
    limit: wanted.size,
    scope: orderScope(deps.authority, deps.clock),
    ids: [...wanted],
  });
  const waiting = ((await bookingsModule?.find(tx, ids))?.found ?? []).filter(
    ({ id, tabId }) => tabId === null && wanted.has(id),
  );
  if (orders.length + waiting.length < wanted.size)
    throw new AppError("invoice_customer.not_found", {});

  const orderIds = orders.map(({ id }) => id);
  const guests = await readOrderGuests(tx, orderIds, bookingsModule);
  const booked: (CustomerBooking & { visit: string })[] = [
    ...waiting.map((booking) => ({ ...booking, visit: booking.id })),
    ...[...guests].flatMap(([visit, { bookings }]) => bookings.map((each) => ({ ...each, visit }))),
  ];
  const bookings = (await bookingsModule?.withPayments(tx, booked, deps.core)) ?? [];
  const bookingOfSale = new Map(
    bookings.flatMap((booking) =>
      booking.payments.flatMap(({ saleId, documentSaleId }) =>
        [saleId, documentSaleId].map((id) => [id, booking] as const),
      ),
    ),
  );
  const visitOfRoot = new Map([
    ...orderIds.map((id) => [id, id] as const),
    ...[...bookingOfSale].map(([saleId, { visit }]) => [saleId, visit] as const),
  ]);
  const rootsOf = groupBy(documentsOf(tx, [...visitOfRoot.keys()]), ({ id }) => id);
  const sales = await readInvoiceCustomerSales(tx, [...rootsOf.keys()]);
  const addresses = groupBy(
    addressesOf(
      tx,
      sales.map(({ saleId }) => saleId),
    ),
    ({ saleId }) => saleId,
  );
  const payments = await emailedPayments(tx, orderIds);

  const bookingKey = (id: string) => `booking:${id}`;
  const saleMentions = (sale: InvoiceCustomerSale): Omit<Mention, "visit">[] => {
    const emailed = addresses.get(sale.saleId) ?? [];
    const booking = bookingOfSale.get(sale.saleId);
    const { name } = sale;
    // The first address is the customer's own: later copies can go to anybody.
    const own = emailed.filter(({ original }) => original).map(({ email }) => emailKey(email));
    const buyer = [
      ...(booking === undefined ? [] : [bookingKey(booking.id)]),
      ...(sale.taxId === "" ? [] : [taxKey(sale)]),
    ];
    if (buyer.length > 0) return [{ keys: [...buyer, ...own], name: name || null }];
    return emailed.map(({ email }) => ({ keys: [emailKey(email)], name: null }));
  };
  const known: Mention[] = [
    ...bookings.map(({ visit, id, contactName, contactPhone }) => ({
      visit,
      keys: [
        bookingKey(id),
        ...(contactPhone === null ? [] : [`phone:${searchPhone(contactPhone, undefined)}`]),
      ],
      name: contactName,
    })),
    ...[...guests].flatMap(([visit, { collection }]) =>
      collection ? { visit, keys: [emailKey(collection.email)], name: collection.name } : [],
    ),
    // The latest first, so that its name is the one the file is under.
    ...[...sales]
      .reverse()
      .flatMap((sale) =>
        saleMentions(sale).flatMap((each) =>
          rootsOf.get(sale.saleId)!.map(({ root }) => ({ ...each, visit: visitOfRoot.get(root)! })),
        ),
      ),
    ...payments.map(({ orderId, email }) => ({
      visit: orderId,
      keys: [emailKey(email)],
      name: null,
    })),
  ];
  const mentions = [
    ...known,
    ...orders.flatMap(({ id, partyName }) =>
      partyName === null ||
      known.some(
        ({ visit, name }) =>
          visit === id && name !== null && foldForSearch(name) === foldForSearch(partyName),
      )
        ? []
        : { visit: id, keys: [`party:${id}`], name: partyName },
    ),
  ];
  const settled = settledKeys(mentions);
  if (settled.size === 0) throw new AppError("invoice_customer.person_unclear", {});
  const theirs = (key: string) => settled.has(key);
  const isTheirEmail = (email: string) => theirs(emailKey(email));
  const named = mentions.filter(({ keys }) => keys.some(theirs));
  const emails = [...settled].flatMap((key) => (key.startsWith("email:") ? key.slice(6) : []));

  return {
    /** How the file names them: by a name, else by an address. */
    customer: named.find(({ name }) => name !== null)?.name ?? emails[0]!,
    leftOut: named.length < mentions.length,
    isTheirEmail,
    sales: sales.filter((sale) =>
      sale.taxId === ""
        ? (addresses.get(sale.saleId) ?? []).some(({ email }) => isTheirEmail(email))
        : theirs(taxKey(sale)),
    ),
    details: {
      bookings: bookings
        .filter(({ id }) => theirs(bookingKey(id)))
        .map((booking) => ({
          name: booking.contactName,
          phone: booking.contactPhone,
          date: booking.bookingDate,
          time: booking.bookingTime,
          partySize: booking.partySize,
          table: booking.tableName,
          status: booking.status,
          staffNotes: booking.notes,
          payments: booking.payments.map(({ invoiceNumber, issuedOn, total, purpose }) => ({
            invoice: invoiceNumber,
            issuedOn,
            total,
            purpose,
          })),
        })),
      orders: orders.map((order) => {
        const collection = guests.get(order.id)?.collection;
        return {
          orderNumber: order.orderNumber,
          openedAt: order.at,
          status: order.status,
          total: order.total,
          tables: order.tables,
          ...(collection && isTheirEmail(collection.email)
            ? {
                collection: {
                  name: collection.name,
                  email: collection.email,
                  wantedAt: collection.wantedAt,
                },
              }
            : {}),
        };
      }),
      onlinePayments: payments
        .filter(({ online, email }) => online && isTheirEmail(email))
        .map(({ email, at, amount, refunded, state }) => ({
          email,
          at,
          amount: centsToDecimal(amount!),
          refunded: centsToDecimal(refunded),
          state,
        })),
    },
  };
}
