import type { Transaction } from "@waitron/db";
import { foldForSearch, searchPhone, searchWords, type SearchPart } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { salesOfVisits } from "./customer-search-visits.js";
import { idSet, scopeRelation } from "./find-bill-transactions.js";

/** The receipts and invoices of each of `visits`, the latest first, each with the customer it names
 * and an address it went to. A visit's payments add rows with no `code`, holding only the
 * address given for its receipt, if any. */
export function documentsOf(tx: Transaction, visits: readonly string[]) {
  // `cross join` is meant: SQLite then starts from these visits and not from every sale by date.
  return tx.all<{
    visit: string;
    saleId: string | null;
    code: string | null;
    number: number;
    name: string | null;
    tax: string | null;
    email: string | null;
  }>(sql`${scopeRelation(sql`(${salesOfVisits(idSet(visits))})`)}
    select coalesce(so.order_id, g.source_sale_id) as visit, s.id as "saleId", sr.code, s.invoice_number as number,
      s.counterparty_legal_name as name, s.counterparty_tax_id as tax, d.recipient as email,
      s.issued_at as at, s.rowid as place
    from invoice_scope g cross join sales s on s.id = g.sale_id
      join invoice_series sr on sr.id = s.series_id
      left join scope_orders so on so.sale_id = g.sale_id
      left join invoice_deliveries d on d.sale_id = g.sale_id
    union select working_order_id, null, null, null, null, null, receipt_email, null, null
      from bill_payments where working_order_id in ${idSet(visits)}
    order by at desc, place desc, email`);
}

/** Somebody a visit names, with the phone, email or tax number its record holds of them. */
export interface KnownPerson {
  name: string | null;
  detail: string | null;
}

/** Whether `value` holds every word of `piece`, as the list matches words. */
function holds(value: string, piece: string): boolean {
  const words = searchWords(value);
  return searchWords(piece).every((typed) =>
    words.some((word) => (typed.length < 3 ? word.startsWith(typed) : word.includes(typed))),
  );
}

/** The name a row shows with, under it, the visit's number that was typed, else the person's own
 * detail. A detail with no name stands in the name's place. */
function rowFor(
  known: readonly KnownPerson[],
  person: KnownPerson | undefined,
  number: string | undefined,
): KnownPerson {
  const name = person?.name ?? known.find((other) => other.name !== null)?.name;
  const detail = number ?? person?.detail ?? null;
  return name ? { name, detail } : { name: detail, detail: null };
}

/** The one of `known` a visit's row is for: whoever was typed, else the first. */
export function chosenCustomer<P extends KnownPerson>(
  known: readonly P[],
  numbers: readonly string[],
  question: readonly SearchPart[],
  callingCode: string | undefined,
): { person: P | undefined; customer: KnownPerson } {
  const pieces = question.flatMap(({ typed }) => typed);
  const score = ({ name, detail }: P) => {
    const others = pieces.filter((piece) => !holds(name ?? "", piece));
    const digits = searchPhone(detail ?? "", callingCode);
    // A word the name holds says nothing about the email that repeats it.
    const typed =
      question.some(({ phone }) => phone !== undefined && digits.includes(phone)) ||
      others.some((piece) => holds(`${detail ?? ""} ${digits}`, piece));
    return pieces.length - others.length + (typed ? 1 : 0);
  };
  const person = [...known].sort((a, b) => score(b) - score(a))[0];
  const figure = (each: string) => each.split("/").at(-1)!;
  const phones = known.map(({ detail }) => searchPhone(detail ?? "", callingCode));
  // The pieces of a phone somebody here has are no number of the visit.
  const typedNumbers = question.flatMap(({ typed, phone }) =>
    phone !== undefined && phones.some((digits) => digits.includes(phone)) ? [] : typed,
  );
  const numberThat = (matches: (each: string, piece: string) => boolean) =>
    numbers.find((each) => typedNumbers.some((piece) => matches(each, piece)));
  const number =
    numberThat(
      (each, piece) => foldForSearch(each) === foldForSearch(piece) || figure(each) === piece,
    ) ?? numberThat((each, piece) => /^\d{2,}$/.test(piece) && figure(each).startsWith(piece));
  return { person, customer: rowFor(known, person, number) };
}

/** Whom a row that showed `shown` is for, `nobody` when it showed no more than a number, or
 * undefined when no row of this visit shows that. A detail says who it is, whatever the name; under
 * a number the name does, and of two people with that name it is the first, as in
 * {@link chosenCustomer}. */
export function personShown<P extends KnownPerson>(
  known: readonly P[],
  numbers: readonly string[],
  shown: KnownPerson,
): P | "nobody" | undefined {
  const same = (row: KnownPerson) => row.name === shown.name && row.detail === shown.detail;
  const byDetail = known.find((person) => same(rowFor(known, person, undefined)));
  if (byDetail) return byDetail;
  if (shown.name === null) return shown.detail === null ? "nobody" : undefined;
  const number = numbers.find((each) => each === (shown.detail ?? shown.name));
  if (number === undefined) return undefined;
  const named = known.find(({ name }) => name === shown.name);
  if (shown.detail !== null) return named;
  return known.every(({ name }) => name === null) ? "nobody" : undefined;
}
