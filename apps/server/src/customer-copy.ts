import { normaliseInvoiceTaxId } from "@waitron/country-packs";
import type { Transaction } from "@waitron/db";
import { holds } from "@waitron/identity";
import {
  AppError,
  centsToDecimal,
  foldForSearch,
  searchPhone,
  type BusinessDayClock,
} from "@waitron/shared";
import { sql } from "drizzle-orm";
import { refundsOfPayments } from "./closed-bill-money.js";
import { personShown, type KnownPerson } from "./customer-find-api-names.js";
import { readVisitPeople, type VisitDeps } from "./customer-find-api-rows.js";
import { salesOfVisits } from "./customer-search-visits.js";
import { idSet, scopeRelation } from "./find-bill-transactions.js";
import { groupBy } from "./group-by.js";
import { readInvoiceCustomerSales, type InvoiceCustomerSale } from "./invoice-customer-data.js";
import { listOrders, orderScope } from "./orders-list.js";
import "./errors.js";

/** One place a visit names somebody: two that share a key are the same person. Each key has the
 * detail a search finds it by, or null when another of the keys stands for it. */
interface Mention {
  name: string | null;
  keys: Record<string, string | null>;
}

/** What the page sends for a ticked row: the visit, and the name and detail the row shows. */
export interface TickedRow extends KnownPerson {
  id: string;
}

const bookingKey = (id: string) => `booking:${id}`;
const partyKey = (visit: string) => `party:${visit}`;
const emailKey = (email: string) => `email:${email.trim().toLowerCase()}`;
const phoneKey = (phone: string) => `phone:${searchPhone(phone, undefined) || phone}`;

function taxKey({ taxId, identifierType, identifierCountryCode }: InvoiceCustomerSale): string {
  return identifierType === undefined
    ? `tax:${normaliseInvoiceTaxId(taxId)}`
    : `tax:${JSON.stringify([identifierType, identifierCountryCode, taxId])}`;
}

/** `keys` with every key of whoever holds one of them. */
function allKeysOf(keys: readonly string[], mentions: readonly Mention[]): Set<string> {
  const all = new Set(keys);
  for (let before = -1; before < all.size;) {
    before = all.size;
    for (const mention of mentions) {
      const own = Object.keys(mention.keys);
      if (own.some((key) => all.has(key))) for (const key of own) all.add(key);
    }
  }
  return all;
}

/** The documents of `roots`, each an order or a booking payment's receipt. */
function documentsOf(tx: Transaction, roots: readonly string[]): string[] {
  return tx
    .all<{ id: string }>(
      sql`${scopeRelation(sql`(${salesOfVisits(idSet(roots))})`)}
      select distinct g.sale_id as id
      from invoice_scope g left join scope_orders so on so.sale_id = g.sale_id
      where coalesce(so.order_id, g.source_sale_id) in ${idSet(roots)}`,
    )
    .map(({ id }) => id);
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
    email: string;
    online: number;
    amount: number | null;
    at: string | null;
    state: string | null;
  }>(sql`select b.id, b.receipt_email as email,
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
 * What the visits of `ticked` hold about the people their rows show, and nothing about anybody else
 * they name. Refuses `invoice_customer.not_found` unless every row is one Find a customer can show
 * this person now, and `invoice_customer.person_unclear` when none of them names anybody.
 */
export async function readCustomerCopy(
  tx: Transaction,
  deps: VisitDeps & { clock: BusinessDayClock },
  ticked: readonly TickedRow[],
) {
  const bookingsModule = holds(deps.authority, "booking.manage") ? deps.bookings : undefined;
  const wanted = new Set(ticked.map(({ id }) => id));
  const { rows: orders } = await listOrders(tx, {
    status: "all",
    dates: "any",
    credited: false,
    limit: wanted.size,
    scope: orderScope(deps.authority, deps.clock),
    ids: [...wanted],
  });
  const waiting = ((await bookingsModule?.find(tx, [...wanted]))?.found ?? []).filter(
    ({ id, tabId }) => tabId === null && wanted.has(id),
  );
  if (orders.length + waiting.length < wanted.size)
    throw new AppError("invoice_customer.not_found", {});

  const orderIds = orders.map(({ id }) => id);
  const visits = await readVisitPeople(tx, { ...deps, bookings: bookingsModule }, [
    ...waiting.map((booking) => ({ id: booking.id, waiting: booking })),
    ...orders.map((order) => ({ id: order.id, order })),
  ]);
  const bookings = [...visits.values()].flatMap((visit) => visit.bookings);
  const bookingOfSale = new Map(
    bookings.flatMap((booking) =>
      booking.payments.flatMap(({ saleId, documentSaleId }) =>
        [saleId, documentSaleId].map((id) => [id, booking] as const),
      ),
    ),
  );
  const sales = await readInvoiceCustomerSales(
    tx,
    documentsOf(tx, [...orderIds, ...bookingOfSale.keys()]),
  );
  const addresses = groupBy(
    addressesOf(
      tx,
      sales.map(({ saleId }) => saleId),
    ),
    ({ saleId }) => saleId,
  );
  const payments = await emailedPayments(tx, orderIds);

  const emailed = (rows: readonly { email: string }[]) =>
    Object.fromEntries(rows.map(({ email }) => [emailKey(email), email]));
  const saleMentions = (sale: InvoiceCustomerSale): Mention[] => {
    const all = addresses.get(sale.saleId) ?? [];
    const booking = bookingOfSale.get(sale.saleId);
    const buyer = {
      ...(booking && { [bookingKey(booking.id)]: null }),
      ...(sale.taxId !== "" && { [taxKey(sale)]: sale.taxId }),
    };
    const each = all.map((address) => ({ name: null, keys: emailed([address]) }));
    if (Object.keys(buyer).length === 0) return each;
    // The first address is the customer's own: later copies can go to anybody.
    const own = emailed(all.filter(({ original }) => original));
    return [{ name: sale.name || null, keys: { ...buyer, ...own } }, ...each];
  };
  const mentions: Mention[] = [
    ...bookings.map(({ id, contactName, contactPhone }) => ({
      name: contactName,
      keys: contactPhone
        ? { [phoneKey(contactPhone)]: contactPhone, [bookingKey(id)]: null }
        : { [bookingKey(id)]: contactName },
    })),
    ...[...visits.values()].flatMap(({ collection }) =>
      collection ? { name: collection.name, keys: emailed([collection]) } : [],
    ),
    // The latest first, so that its name is the one the file is under.
    ...[...sales].reverse().flatMap(saleMentions),
    ...payments.map((payment) => ({ name: null, keys: emailed([payment]) })),
    ...[...visits].flatMap(([visit, { people }]) =>
      people.flatMap(({ name, detail, booking }) => {
        if (detail !== null || booking) return [];
        const same = people.filter(
          (each) => foldForSearch(each.name ?? "") === foldForSearch(name!),
        );
        return { name, keys: { [partyKey(visit)]: same.length > 1 ? null : name } };
      }),
    ),
  ];

  const saleById = new Map(sales.map((sale) => [sale.saleId, sale]));
  const shown = ticked.flatMap((row) => {
    const { people, numbers } = visits.get(row.id)!;
    const person = personShown(people, numbers, row);
    if (person === undefined) throw new AppError("invoice_customer.not_found", {});
    if (person === "nobody") return [];
    if (person.booking) return bookingKey(person.booking.id);
    if (person.saleId) return taxKey(saleById.get(person.saleId)!);
    return person.detail === null ? partyKey(row.id) : emailKey(person.detail);
  });
  if (shown.length === 0) throw new AppError("invoice_customer.person_unclear", {});
  const settled = allKeysOf(shown, mentions);
  const theirs = (key: string) => settled.has(key);
  const isTheirEmail = (email: string) => theirs(emailKey(email));
  const named = mentions.filter(({ keys }) => Object.keys(keys).some(theirs));
  const detailsOf = (each: readonly Mention[]) =>
    each.flatMap(({ keys }) =>
      Object.entries(keys).flatMap(([key, detail]) => (detail === null ? [] : { key, detail })),
    );
  const others = new Map<string, string>();
  for (const { key, detail } of detailsOf(mentions))
    if (!theirs(key) && !others.has(key)) others.set(key, detail);

  return {
    /** How the file names them: by a name, else by a detail. */
    customer: named.find(({ name }) => name !== null)?.name ?? detailsOf(named)[0]!.detail,
    /** What the visits hold of anybody else: a phone, email or tax number, or a name alone. */
    leftOut: [...others.values()],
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
        const collection = visits.get(order.id)!.collection;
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
