import { sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { formatInvoiceNumber } from "@waitron/core";
import { firstOfRepeatsSql, originalIsReceipt, sales, type Transaction } from "@waitron/db";
import { validatedRangeWindow } from "@waitron/reporting";
import { rawCentsToDecimal, type Decimal } from "@waitron/shared";
import { invoiceTypeSql } from "./invoice-typing.js";
import { INVOICE_SEARCH } from "./orders-list.js";

export const TAX_OFFICE_KINDS = ["F1", "F2", "R1", "R4", "R5"] as const;
export type TaxOfficeKind = (typeof TAX_OFFICE_KINDS)[number];
export const TAX_OFFICE_PAGE_SIZE = 50;

export interface TaxOfficeCursor {
  at: string;
  id: string;
}

export interface TaxOfficeFilter {
  /** Venue calendar days, both inclusive. */
  issued: { from: string; to: string; timeZone: string };
  search?: string;
  /** Basis points. */
  rate?: number;
  /** Whole cents, matched against the filed total, any filed base or any filed VAT amount. */
  amount?: number;
  /** Calendar days, each inclusive; a sale's operation day is its supply day, else its issue day. */
  operation?: { from?: string; to?: string };
  kind?: TaxOfficeKind;
  after?: TaxOfficeCursor;
  limit: number;
}

export interface TaxOfficeInvoice {
  id: string;
  number: string;
  kind: TaxOfficeKind;
  issuedAt: string;
  issueDate: string;
  /** `HH:MM:SS`, as filed, as `issueDate` is. */
  issueTime: string;
  /** Null when it is the issue date. */
  operationDate: string | null;
  customerName: string | null;
  customerTaxId: string | null;
  vat: { rate: string; base: string; tax: string }[];
  total: Decimal;
  /** The version of the invoice a corrective names as the one it corrects. */
  corrects: string[];
  /** On a receipt's credit and its full invoice, the receipt made a full invoice. */
  reissueOf: string | null;
  cancelledAt: string | null;
}

export interface TaxOfficePage {
  rows: TaxOfficeInvoice[];
  next: TaxOfficeCursor | null;
}

const BARE_NUMBER = /^\d{1,9}$/;

// The issue date and time as filed: the issue instant moved by the offset filed with it.
const FILED_SHIFT = sql`printf('%+d minutes', s.issued_offset_minutes)`;
const ISSUE_DATE = sql`date(s.issued_at, ${FILED_SHIFT})`;
const ISSUE_TIME = sql`time(s.issued_at, ${FILED_SHIFT})`;

// `tax-office-list.kinds.e2e.test.ts` pins one filed sale of each kind.
const KIND = invoiceTypeSql(alias(sales, "s"));

// A restatement files its restated figures; its `total` and `vat_breakdown` hold the change. A
// correction issued again that restates nothing files the first refused one's change.
const filed = (restated: string, change: string) =>
  sql`coalesce(s.${sql.raw(restated)}, case when s.repeats_sale_id is null
    then s.${sql.raw(change)} else (select f.${sql.raw(change)} from sales f
      where f.id = ${firstOfRepeatsSql(sql`s.id`)}) end)`;
const FILED_TOTAL = filed("restated_total", "total");
const FILED_SPLIT = filed("restated_vat_breakdown", "vat_breakdown");

// The JSON breakdown holds decimal text; scaled and rounded, it compares exactly with whole units.
const scaled = (field: string) =>
  sql`cast(round(json_extract(b.value, ${`$.${field}`}) * 100) as integer)`;

function searchClause(search: string): SQL {
  const trimmed = search.trim();
  const invoice = INVOICE_SEARCH.exec(trimmed);
  if (invoice !== null)
    return sql`(sr.code = ${invoice[1]} collate nocase and s.invoice_number = ${Number(invoice[2])})`;
  const taxId = sql`upper(substr(s.counterparty_tax_id, 1, ${trimmed.length})) = upper(${trimmed})`;
  if (BARE_NUMBER.test(trimmed)) return sql`(s.invoice_number = ${Number(trimmed)} or ${taxId})`;
  return sql`(waitron_search_rank(${search}, s.counterparty_legal_name) is not null or ${taxId})`;
}

function filterClauses(filter: TaxOfficeFilter): SQL[] {
  const { from, to, timeZone } = filter.issued;
  const clauses = [
    validatedRangeWindow({
      fromBusinessDay: from,
      toBusinessDay: to,
      timeZone,
      dayCutover: "00:00",
      cutoverChanges: [],
    })(sql`s.issued_at`),
  ];
  if (filter.search !== undefined) clauses.push(searchClause(filter.search));
  if (filter.rate !== undefined)
    clauses.push(sql`exists (select 1 from json_each(${FILED_SPLIT}) b
      where ${scaled("rate")} = ${filter.rate})`);
  if (filter.amount !== undefined)
    clauses.push(sql`(${FILED_TOTAL} = ${filter.amount} or exists (select 1 from json_each(${FILED_SPLIT}) b
      where ${scaled("base")} = ${filter.amount} or ${scaled("tax")} = ${filter.amount}))`);
  const operationDate = sql`coalesce(s.supply_day, ${ISSUE_DATE})`;
  if (filter.operation?.from !== undefined)
    clauses.push(sql`${operationDate} >= ${filter.operation.from}`);
  if (filter.operation?.to !== undefined)
    clauses.push(sql`${operationDate} <= ${filter.operation.to}`);
  if (filter.kind !== undefined) clauses.push(sql`(${KIND}) = ${filter.kind}`);
  if (filter.after !== undefined) {
    const { at, id } = filter.after;
    clauses.push(sql`(s.issued_at < ${at} or (s.issued_at = ${at} and s.id < ${id}))`);
  }
  return clauses;
}

/** One page, newest first, then by id, so sales issued at the same instant keep one order. */
export function taxOfficeInvoicesSql(filter: TaxOfficeFilter): SQL {
  return sql`
    select s.id as id, sr.code as series_code, s.invoice_number as invoice_number,
      s.issued_at as issued_at, ${ISSUE_DATE} as issue_date,
      ${ISSUE_TIME} as issue_time, s.supply_day as supply_day,
      s.counterparty_legal_name as customer_name, s.counterparty_tax_id as customer_tax_id,
      ${FILED_SPLIT} as vat_breakdown, cast(${FILED_TOTAL} as text) as total, ${KIND} as kind,
      case when s.restates_sale_id is null and s.replaces_original = 0
        and s.repeats_sale_id is null then s.corrects_sale_id end as differences_of,
      cs.code as corrected_series, c.invoice_number as corrected_number,
      rs.code as reissued_series, r.invoice_number as reissued_number,
      sv.voided_at as cancelled_at
    from sales s
    join invoice_series sr on sr.id = s.series_id
    left join sale_voids sv on sv.sale_id = s.id
    left join sales c on c.id = coalesce(s.repeats_sale_id, s.restates_sale_id, s.corrects_sale_id)
    left join invoice_series cs on cs.id = c.series_id
    left join sale_reissues ri on ri.invoice_sale_id = s.id
      and ${originalIsReceipt(sql`ri.original_sale_id`)}
    left join sales r on r.id = coalesce(s.credits_sale_id, ri.original_sale_id)
    left join invoice_series rs on rs.id = r.series_id
    where ${sql.join(filterClauses(filter), sql` and `)}
    order by s.issued_at desc, s.id desc
    limit ${filter.limit + 1}`;
}

interface RawRow extends Record<string, unknown> {
  id: string;
  series_code: string;
  invoice_number: number;
  issued_at: string;
  issue_date: string;
  issue_time: string;
  supply_day: string | null;
  customer_name: string | null;
  customer_tax_id: string | null;
  vat_breakdown: string;
  total: string;
  kind: TaxOfficeKind;
  /** On a correction by differences, the invoice it corrects; null on one issued again. */
  differences_of: string | null;
  corrected_series: string | null;
  corrected_number: number | null;
  reissued_series: string | null;
  reissued_number: number | null;
  cancelled_at: string | null;
}

function toInvoice(row: RawRow): TaxOfficeInvoice {
  const operationDate = row.supply_day ?? row.issue_date;
  return {
    id: row.id,
    number: formatInvoiceNumber(row.series_code, row.invoice_number),
    kind: row.kind,
    issuedAt: row.issued_at,
    issueDate: row.issue_date,
    issueTime: row.issue_time,
    operationDate: operationDate === row.issue_date ? null : operationDate,
    customerName: row.customer_name,
    customerTaxId: row.customer_tax_id,
    vat: (JSON.parse(row.vat_breakdown) as TaxOfficeInvoice["vat"]).map(({ rate, base, tax }) => ({
      rate,
      base,
      tax,
    })),
    total: rawCentsToDecimal(row.total),
    corrects:
      row.corrected_series !== null && row.corrected_number !== null
        ? [formatInvoiceNumber(row.corrected_series, row.corrected_number)]
        : [],
    reissueOf:
      row.reissued_series !== null && row.reissued_number !== null
        ? formatInvoiceNumber(row.reissued_series, row.reissued_number)
        : null,
    cancelledAt: row.cancelled_at,
  };
}

/**
 * The number of the latest version of each invoice in `targets` that a restatement has replaced:
 * the restatement of it that no sale restates. Every restatement of an invoice corrects that
 * invoice (`sales_restatement_names_latest` admits one only naming the invoice or a restatement
 * correcting it), and a correction by differences names its invoice's latest version: the same
 * trigger refuses a restatement once the invoice holds one, so the version found is the one it
 * named when filed.
 */
async function latestVersionNumbers(
  tx: Transaction,
  targets: readonly string[],
): Promise<Map<string, string>> {
  if (targets.length === 0) return new Map();
  const { rows } = await tx.execute<{ target: string; code: string; invoice_number: number }>(sql`
    select r.corrects_sale_id as target, rs.code as code, r.invoice_number as invoice_number
    from sales r join invoice_series rs on rs.id = r.series_id
    where r.restates_sale_id is not null
      and r.corrects_sale_id in (${sql.join(
        [...new Set(targets)].map((id) => sql`${id}`),
        sql`, `,
      )})
      and not exists (select 1 from sales later where later.restates_sale_id = r.id)`);
  const latest = new Map<string, string>();
  for (const row of rows) {
    if (latest.has(row.target)) {
      throw new Error(`sales: the restatements of ${row.target} do not end in one version`);
    }
    latest.set(row.target, formatInvoiceNumber(row.code, row.invoice_number));
  }
  return latest;
}

export async function listTaxOfficeInvoices(
  tx: Transaction,
  filter: TaxOfficeFilter,
): Promise<TaxOfficePage> {
  const { rows: read } = await tx.execute<RawRow>(taxOfficeInvoicesSql(filter));
  const page = read.slice(0, filter.limit);
  const latest = await latestVersionNumbers(
    tx,
    page.flatMap((row) => (row.differences_of === null ? [] : [row.differences_of])),
  );
  const rows = page.map((row) => {
    const invoice = toInvoice(row);
    const named = row.differences_of === null ? undefined : latest.get(row.differences_of);
    return named === undefined ? invoice : { ...invoice, corrects: [named] };
  });
  const last = rows.at(-1);
  return {
    rows,
    next:
      read.length > filter.limit && last !== undefined ? { at: last.issuedAt, id: last.id } : null,
  };
}

/** How many sales `listTaxOfficeInvoices` would answer for `issued` with no other filter. */
export async function countTaxOfficeInvoices(
  tx: Transaction,
  issued: TaxOfficeFilter["issued"],
): Promise<number> {
  const { rows } = await tx.execute<{ n: number }>(
    sql`select count(*) as n from sales s where ${sql.join(filterClauses({ issued, limit: 0 }), sql` and `)}`,
  );
  return rows[0]!.n;
}
