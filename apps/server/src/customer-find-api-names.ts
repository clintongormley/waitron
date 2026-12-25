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

/** The one of `known` a visit's row is for, whoever was typed, else the first; and what it shows:
 * the name over a typed number of the visit or their detail. A full invoice's is only for whom it
 * names (`invoice`): typed whole unless the rest is another's, its start only when typed alone. */
export function chosenCustomer<P extends KnownPerson & { invoice?: string }>(
  known: readonly P[],
  numbers: readonly string[],
  question: readonly SearchPart[],
  callingCode: string | undefined,
): { person: P | undefined; customer: KnownPerson } {
  const score = ({ name, detail }: P) => {
    const others = pieces.filter((piece) => !holds(name ?? "", piece));
    const digits = searchPhone(detail ?? "", callingCode);
    // A word the name holds says nothing about the email that repeats it.
    const theirPhone = question.find(({ phone }) => phone !== undefined && digits.includes(phone));
    const typed = others.some((piece) => holds(`${detail ?? ""} ${digits}`, piece)) ? 1 : 0;
    return pieces.length - others.length + (theirPhone?.typed.length ?? typed);
  };
  const figure = (each: string) => each.split("/").at(-1)!;
  const phones = known.map(({ detail }) => searchPhone(detail ?? "", callingCode));
  // The pieces of a phone somebody here has are no number of the visit.
  const typedNumbers = question.flatMap(({ typed, phone }) =>
    phone !== undefined && phones.some((digits) => digits.includes(phone)) ? [] : typed,
  );
  const numberThat = (matches: (each: string, piece: string) => boolean) =>
    numbers.find((each) => typedNumbers.some((piece) => matches(each, piece)));
  const whole = numberThat(
    (each, piece) => foldForSearch(each) === foldForSearch(piece) || figure(each) === piece,
  );
  const number =
    whole ?? numberThat((each, piece) => /^\d{2,}$/.test(piece) && figure(each).startsWith(piece));
  const theirs = known.find(({ invoice }) => invoice && invoice === number);
  const ofInvoice = (each: string) =>
    theirs && (foldForSearch(each) === foldForSearch(number!) || figure(number!).startsWith(each));
  const pieces = question.flatMap(({ typed }) => typed.filter((each) => !ofInvoice(each)));
  const first = theirs && (whole !== undefined || pieces.length === 0) ? [theirs] : [];
  const best = [...first, ...known].sort((a, b) => score(b) - score(a))[0];
  const person =
    theirs || number === undefined || best?.name ? best : known.find(({ name }) => name);
  const detail = (theirs && best?.invoice !== number ? null : number) ?? person?.detail ?? null;
  const name = person?.name;
  return { person, customer: name ? { name, detail } : { name: detail, detail: null } };
}
