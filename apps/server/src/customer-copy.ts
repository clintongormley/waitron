import { normaliseInvoiceTaxId } from "@waitron/country-packs";
import { isTipUsed, type Transaction } from "@waitron/db";
import { holds } from "@waitron/identity";
import type { CustomerBooking } from "@waitron/module";
import {
  AppError,
  bookingTableNames,
  centsToDecimal,
  foldForSearch,
  searchPhone,
  type BusinessDayClock,
} from "@waitron/shared";
import { sql } from "drizzle-orm";
import { refundsOfPayments } from "./closed-bill-money.js";
import { documentsOf, type KnownPerson } from "./customer-find-api-names.js";
import { readVisitPeople, type VisitDeps } from "./customer-find-api-rows.js";
import { idSet } from "./find-bill-transactions.js";
import { groupBy } from "./group-by.js";
import { readInvoiceCustomerSales, type InvoiceCustomerSale } from "./invoice-customer-data.js";
import { listOrders, orderScope } from "./orders-list.js";
import "./errors.js";

/** One place a visit names somebody: two with one key are the same person. `detail` is what a search
 * finds them by, or null when another place gives the same. */
interface Mention {
  key: string;
  name: string | null;
  detail: string | null;
}

/** What the page sends for a ticked row: the visit and whom the row is for, as Find a customer said;
 * nobody when both are null. */
export interface TickedRow extends KnownPerson {
  id: string;
}

/** A phone alone can be a couple's, or a dash for none, so the name stands with it. */
const phoneOf = ({ contactPhone }: CustomerBooking) => searchPhone(contactPhone ?? "", undefined);
const bookingKey = (booking: CustomerBooking) =>
  `booking:${phoneOf(booking) || booking.id}:${foldForSearch(booking.contactName)}`;
const partyKey = (visit: string) => `party:${visit}`;
const emailKey = (email: string) => `email:${email.trim().toLowerCase()}`;
/** An online guest: an address alone can be a couple's too. */
const guestKey = ({ name, email }: { name: string; email: string }) =>
  `guest:${emailKey(email)}:${foldForSearch(name)}`;

function taxKey({ taxId, identifierType, identifierCountryCode }: InvoiceCustomerSale): string {
  return identifierType === undefined
    ? `tax:${normaliseInvoiceTaxId(taxId)}`
    : `tax:${JSON.stringify([identifierType, identifierCountryCode, taxId])}`;
}

/** Every address each of `saleIds` was emailed to, or was to be, and whether its original reached it. */
function addressesOf(tx: Transaction, saleIds: readonly string[]) {
  return tx.all<{ saleId: string; email: string; original: number | null }>(sql`
    select sale_id as "saleId", recipient as email,
      max(designation = 'original' and 'sent' in (status, reported_outcome)) as original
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
      .filter((refund) => refund.state === "completed" && !isTipUsed(refund))
      .reduce((sum, { appliedAmount, tipAmount }) => sum + appliedAmount + tipAmount, 0),
  }));
}

/**
 * What the visits of `ticked` hold about the people their rows are for, and nothing about anybody else
 * they name. Refuses `invoice_customer.not_found` unless every row is one Find a customer can show
 * this person now, and `customer_copy.nobody_named` when none of them is for anybody.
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
  // A bill reopened as another is two visits with one booking, the same object in both.
  const bookings = [...new Set([...visits.values()].flatMap((visit) => visit.bookings))];
  const roots = new Set([
    ...orderIds,
    ...bookings.flatMap(({ payments }) =>
      payments.flatMap(({ saleId, documentSaleId }) => [saleId, documentSaleId]),
    ),
  ]);
  const documents = (await documentsOf(tx, [...roots])).flatMap(({ visit, saleId }) =>
    saleId !== null && roots.has(visit) ? saleId : [],
  );
  const sales = await readInvoiceCustomerSales(tx, [...new Set(documents)]);
  const addresses = groupBy(
    addressesOf(
      tx,
      sales.map(({ saleId }) => saleId),
    ),
    ({ saleId }) => saleId,
  );
  const payments = await emailedPayments(tx, orderIds);

  const emailed = ({ email }: { email: string }): Mention => ({
    key: emailKey(email),
    name: null,
    detail: email,
  });
  const sharesPhone = (one: CustomerBooking) =>
    bookings.some(
      (other) => phoneOf(other) === phoneOf(one) && bookingKey(other) !== bookingKey(one),
    );
  const mentions: Mention[] = [
    ...bookings.flatMap((booking) => [
      {
        key: bookingKey(booking),
        name: booking.contactName,
        // A search for a phone two people share does not say which of them is meant.
        detail:
          phoneOf(booking) && !sharesPhone(booking) ? booking.contactPhone : booking.contactName,
      },
      ...(booking.email === null ? [] : [emailed({ email: booking.email })]),
    ]),
    ...[...visits.values()].flatMap(({ collection }) =>
      collection
        ? [{ key: guestKey(collection), name: collection.name, detail: null }, emailed(collection)]
        : [],
    ),
    // The latest first, so that its name is the one the file is under. An address is never joined to
    // the buyer: nothing recorded says they are one person.
    ...[...sales]
      .reverse()
      .flatMap((sale) => [
        ...(sale.taxId === ""
          ? []
          : [{ key: taxKey(sale), name: sale.name || null, detail: sale.taxId }]),
        ...(addresses.get(sale.saleId) ?? []).map(emailed),
      ]),
    ...payments.map(emailed),
    ...[...visits].flatMap(([visit, { people }]) =>
      people.flatMap(({ name, detail, booking }) => {
        if (detail !== null || booking) return [];
        const same = people.filter(
          (each) => foldForSearch(each.name ?? "") === foldForSearch(name!),
        );
        return { key: partyKey(visit), name, detail: same.length > 1 ? null : name };
      }),
    ),
  ];

  const saleById = new Map(sales.map((sale) => [sale.saleId, sale]));
  const shown = ticked.flatMap((row) => {
    if (row.name === null && row.detail === null) return [];
    const person = visits
      .get(row.id)!
      .people.find(({ name, detail }) => name === row.name && detail === row.detail);
    if (person === undefined) throw new AppError("invoice_customer.not_found", {});
    if (person.booking) return bookingKey(person.booking);
    if (person.saleId) return taxKey(saleById.get(person.saleId)!);
    if (person.detail === null) return partyKey(row.id);
    const { name, detail: email } = person;
    return [emailKey(email), ...(name === null ? [] : [guestKey({ name, email })])];
  });
  if (shown.length === 0) throw new AppError("customer_copy.nobody_named", {});
  const settled = new Set(shown);
  for (const booking of bookings)
    if (booking.email !== null && settled.has(bookingKey(booking)))
      settled.add(emailKey(booking.email));
  const theirs = (key: string) => settled.has(key);
  const isTheirEmail = (email: string) => theirs(emailKey(email));
  const named = mentions.filter(({ key }) => theirs(key));
  const theirBookings = bookings.filter((booking) => theirs(bookingKey(booking)));
  const isTheirs = (sale: InvoiceCustomerSale) =>
    (sale.taxId !== "" && theirs(taxKey(sale))) ||
    (addresses.get(sale.saleId) ?? []).some(
      ({ email, original }) => (original || sale.taxId === "") && isTheirEmail(email),
    );
  const without = new Set(sales.filter((sale) => !isTheirs(sale)).map(taxKey));
  const others = new Map<string, string>();
  for (const { key, detail } of mentions)
    if (detail !== null && !theirs(key) && !others.has(key))
      if (!key.startsWith("tax:") || without.has(key)) others.set(key, detail);
  for (const { collection } of visits.values())
    if (collection && isTheirEmail(collection.email) && !theirs(guestKey(collection)))
      others.set(guestKey(collection), collection.name);

  return {
    /** How the file names them: by a name, else by a detail. */
    customer: named.find(({ name }) => name !== null)?.name ?? named[0]!.detail!,
    /** What the visits hold of anybody else: a phone, email or tax number, or a name alone. */
    leftOut: [...others.values()],
    isTheirEmail,
    sales: sales.filter(isTheirs),
    details: {
      bookings: theirBookings.map((booking) => ({
        name: booking.contactName,
        phone: booking.contactPhone,
        email: booking.email,
        language: booking.language,
        source: booking.source,
        date: booking.bookingDate,
        time: booking.bookingTime,
        partySize: booking.partySize,
        table: bookingTableNames(booking.tables),
        status: booking.status,
        notes: booking.notes,
        allergens: booking.allergens,
        asks: booking.asks,
        asksLimit: booking.asksLimit,
        payments: booking.payments.map(({ invoiceNumber, issuedOn, total, note }) => ({
          invoice: invoiceNumber,
          issuedOn,
          total,
          ...(note && { note }),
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
          ...(collection && theirs(guestKey(collection))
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
