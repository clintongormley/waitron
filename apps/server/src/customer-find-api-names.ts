import { formatInvoiceNumber } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import { foldForSearch, searchPhone, searchWords, type SearchPart } from "@waitron/shared";
import { sql } from "drizzle-orm";
import { salesOfVisits } from "./customer-search-visits.js";
import { idSet, scopeRelation } from "./find-bill-transactions.js";

/** Somebody a visit names, by what its records hold of them. */
export interface KnownPerson {
  readonly name: string | null;
  readonly phone?: string | null;
  readonly email?: string | null;
  readonly tax?: string | null;
}

/** Who a row is for. `detail` is what was typed when that matched a number, a phone, an email or a
 * tax number, otherwise the phone, the email or the tax number, in that order. */
export interface FoundCustomer {
  name: string | null;
  detail: { kind: "order" | "invoice" | "phone" | "email" | "tax"; value: string } | null;
}

/** The receipts and invoices of each of `visits`, the latest first, with the customer each names. */
export async function documentsOf(tx: Transaction, visits: readonly string[]) {
  const rows = await tx.all<{
    visit: string;
    code: string;
    number: number;
    name: string | null;
    tax: string | null;
  }>(sql`${scopeRelation(sql`(${salesOfVisits(idSet(visits))})`)}
    select distinct coalesce(so.order_id, g.source_sale_id) as visit, sr.code,
      s.invoice_number as number, s.counterparty_legal_name as name, s.counterparty_tax_id as tax,
      s.issued_at, s.rowid
    from invoice_scope g join sales s on s.id = g.sale_id
      join invoice_series sr on sr.id = s.series_id
      left join scope_orders so on so.sale_id = g.sale_id
    order by s.issued_at desc, s.rowid desc`);
  return rows.map(({ code, number, ...row }) => ({
    ...row,
    number: formatInvoiceNumber(code, number),
  }));
}

/** The addresses the receipts and invoices of each of `visits` went to. */
export function documentEmailsOf(tx: Transaction, visits: readonly string[]) {
  return tx.all<{ visit: string; email: string }>(
    sql`${scopeRelation(sql`(${salesOfVisits(idSet(visits))})`)}
      select distinct coalesce(so.order_id, g.source_sale_id) as visit, d.recipient as email
      from invoice_scope g join invoice_deliveries d on d.sale_id = g.sale_id
        left join scope_orders so on so.sale_id = g.sale_id
      where d.recipient is not null
      union select working_order_id, receipt_email from bill_payments
        where working_order_id in ${idSet(visits)} and receipt_email is not null
      order by email`,
  );
}

/** Whether `value` holds every word of `piece`, as the list matches words. */
function holds(value: string | null | undefined, piece: string): boolean {
  const words = searchWords(value ?? "");
  return searchWords(piece).every((typed) =>
    words.some((word) => (typed.length < 3 ? word.startsWith(typed) : word.includes(typed))),
  );
}

export function foundCustomer(
  known: readonly KnownPerson[],
  numbers: { order: number | null; invoices: readonly string[] },
  question: readonly SearchPart[],
  callingCode: string | undefined,
): { customer: FoundCustomer; person: KnownPerson | undefined } {
  const pieces = question.flatMap(({ typed }) => typed);
  const heldPhone = ({ phone }: KnownPerson) => {
    const saved = searchPhone(phone ?? "", callingCode);
    return question.some(
      ({ typed, phone: whole }) =>
        (whole !== undefined && saved.includes(whole)) ||
        typed.some((piece) => /^\d{3,}$/.test(piece) && saved.includes(piece)),
    );
  };
  const matched = ({ name, phone, email, tax }: KnownPerson): FoundCustomer["detail"] => {
    // A word the name holds says nothing about the email that repeats it.
    const beside = pieces.filter((piece) => !holds(name, piece));
    if (phone && heldPhone({ name, phone })) return { kind: "phone", value: phone };
    if (email && beside.some((piece) => holds(email, piece)))
      return { kind: "email", value: email };
    if (tax && beside.some((piece) => holds(tax, piece))) return { kind: "tax", value: tax };
    return null;
  };
  const score = (person: KnownPerson) =>
    pieces.filter((piece) => holds(person.name, piece)).length + (matched(person) ? 1 : 0);
  const person = [...known].sort((a, b) => score(b) - score(a))[0];
  const typedNumber = (number: string) =>
    pieces.some((piece) =>
      /^\d{2,}$/.test(piece)
        ? number.split("/").at(-1)!.startsWith(piece)
        : foldForSearch(number) === foldForSearch(piece),
    );
  const order = numbers.order === null ? "" : String(numbers.order);
  const invoice = numbers.invoices.find(typedNumber);
  const { phone, email, tax } = person ?? {};
  let detail = person ? matched(person) : null;
  if (order !== "" && typedNumber(order)) detail = { kind: "order", value: order };
  else if (invoice !== undefined) detail = { kind: "invoice", value: invoice };
  else if (phone) detail ??= { kind: "phone", value: phone };
  else if (email) detail ??= { kind: "email", value: email };
  else if (tax) detail ??= { kind: "tax", value: tax };
  const name = person?.name ?? known.find((other) => other.name !== null)?.name ?? null;
  return { customer: { name, detail }, person };
}
