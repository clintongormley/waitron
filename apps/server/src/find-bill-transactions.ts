import { orderAtPlace, recordedPlace, type Place } from "./find-bill-places.js";
import { timeSearch } from "./find-bill-time.js";
import {
  guestHoldAt,
  keptBillShares,
  openExcess,
  overpaidRelation,
  tableNames,
} from "./overpaid-bills.js";
import { tipSourcesSql } from "./closed-bill-money.js";
import { billStaffNames, keptTipShares } from "./kept-tip-shares.js";
import { sql, type SQL } from "drizzle-orm";
import {
  receivedBeforeTip,
  advancesStillTakenOff,
  correctivesOf,
  firstOfRepeatsSql,
  readVenueClock,
  isTipUsed,
  tipUsedSql,
  type Transaction,
} from "@waitron/db";
import {
  businessDayAt,
  businessDayBounds,
  centsToDecimal,
  AppError,
  rawCentsToDecimal,
  stringToCents,
  type BusinessDayClock,
} from "@waitron/shared";
import { resolveFindBillDates } from "./find-bill-dates.js";
import { latestVersionIdSql } from "./latest-version-sql.js";
import type {
  KeptTipShare,
  DateWindow,
  SalePlace,
  TransactionRow,
  TransactionsPage,
  TransactionsQuery,
} from "./find-bill-types.js";
import type { FoundSales, NamedTable } from "./find-bill-word-search.js";
import { VENUE_SERVICE } from "./modules.js";
import type { OrderZoneCondition } from "./zone-access.js";
import "./errors.js";

/**
 * The amount a search names, in cents, or null when it names none. `strong` when it was written as
 * money, with a separator or a €, so its amount matches come before its word matches.
 */
export function amountSearchCents(q: string): { cents: number; strong: boolean } | null {
  const parts = /^([-−]?)(€?)([-−]?)(\d+(?:[.,]\d{1,2})?)(€?)$/.exec(q.replace(/[\s\u2060]+/g, ""));
  if (parts === null) return null;
  const [, signBefore, euroBefore, signAfter, digits, euroAfter] = parts;
  if ((signBefore !== "" && signAfter !== "") || (euroBefore !== "" && euroAfter !== ""))
    return null;
  let cents: number;
  try {
    cents = stringToCents(digits!.replace(",", "."));
  } catch (error) {
    if (error instanceof AppError) return null;
    throw error;
  }
  return { cents, strong: euroBefore !== "" || euroAfter !== "" || /[.,]/.test(digits!) };
}

/** `saleIds`, when given, is a SQL set of the sales whose scope is wanted. */
export function scopeRelation(saleIds?: SQL): SQL {
  // SQLite keeps a cross join's table order, so the scoped sales are read first and each found by
  // id; left to choose, readSalePlaces's read ranges over every sale holding an order.
  const join = saleIds === undefined ? sql`join` : sql`cross join`;
  return sql`with recursive invoice_scope(sale_id, source_sale_id) as (
    select s.id, s.id from sales s ${saleIds === undefined ? sql`` : sql`where s.id in ${saleIds}`}
    union
    select g.sale_id, s.corrects_sale_id from invoice_scope g join sales s on s.id = g.source_sale_id
      where s.corrects_sale_id is not null
    union
    select g.sale_id, s.credits_sale_id from invoice_scope g join sales s on s.id = g.source_sale_id
      where s.credits_sale_id is not null
    union
    select g.sale_id, r.original_sale_id from invoice_scope g
      join sale_reissues r on r.invoice_sale_id = g.source_sale_id
  ), scope_orders as (
    select g.sale_id, s.working_order_id as order_id from invoice_scope g
      ${join} sales s on s.id = g.source_sale_id where s.working_order_id is not null
    union
    select g.sale_id, bp.working_order_id from invoice_scope g
      join bill_advances ba on ba.advance_sale_id = g.source_sale_id
      join bill_payments bp on bp.id = ba.bill_payment_id
  )`;
}

export function saleAtPlace(saleId: SQL, place: Place): SQL {
  return sql`exists(${scopeRelation(sql`(${saleId})`)}
    select 1 from scope_orders so where ${orderAtPlace(sql`so.order_id`, place)})`;
}

/** Only linked invoices need the recursive walk before sorting the history. */
export function eligibleSale(place: Place, inZones?: OrderZoneCondition, checkedOrder?: SQL): SQL {
  const chosen = place.zoneId || place.departmentId;
  if (!chosen && !inZones) return sql`1`;
  const sale = sql`candidate.id`;
  const order = sql`candidate.working_order_id`;
  const allowed = inZones?.(order) ?? sql`1`;
  return sql`case
    when candidate.corrects_sale_id is not null or candidate.credits_sale_id is not null
      or candidate.id in (select invoice_sale_id from sale_reissues)
      or candidate.id in (select advance_sale_id from bill_advances)
    then ${inZones ? saleScopeInZones(sale, inZones) : sql`1`}
      and ${chosen ? saleAtPlace(sale, place) : sql`1`}
    else ${chosen ? orderAtPlace(order, place) : sql`1`}
      and ${checkedOrder && inZones ? sql`case when ${order} = ${checkedOrder} then 1 else ${allowed} end` : allowed} end`;
}

function scopeCondition(inZones?: OrderZoneCondition, place?: Place): SQL {
  if (place?.zoneId || place?.departmentId)
    return sql`exists(select 1 from scope_orders so join working_orders place on place.id=so.order_id
      where so.sale_id = s.id group by so.sale_id
      having max(${recordedPlace(place)}) = 1
        ${inZones ? sql`and min(case when ${inZones(sql`so.order_id`)} then 1 else 0 end) = 1` : sql.empty()})`;
  if (inZones === undefined) return sql`1`;
  // Every source matters: allowing one order must not reveal another order's invoice facts.
  return sql`not exists(select 1 from scope_orders so
    where so.sale_id = s.id and not (${inZones(sql`so.order_id`)}))`;
}

/**
 * True when `inZones` admits every order of the sale `saleId` names, as Find a bill decides it: the
 * sale's own bill, the bill an advance's payment is on, and those of the invoices it corrects,
 * replaces or credits, or the receipt a full invoice was made from.
 */
export function saleScopeInZones(saleId: SQL, inZones: OrderZoneCondition): SQL {
  return sql`not exists(${scopeRelation(sql`(${saleId})`)}
    select 1 from scope_orders so where not (${inZones(sql`so.order_id`)}))`;
}

const correctedSale = sql`case when t.replaces_original = 1 then t.corrects_sale_id else t.id end`;
const firstRowid = sql`(select f.rowid from sales f where f.id = ${firstOfRepeatsSql(sql`s.id`)})`;

/** True when the corrective `s` leaves nothing of the meal on the sale it corrects, by the rule
 * `cancelsInvoice` uses for the printed document: that sale's stored total plus each corrective of it
 * written no later than `s`, or than the first correction it repeats, is zero and no advance still
 * pays for part of it. */
export const leavesNoMealSql = sql`(select t.total + (
    select coalesce(sum(k.total), 0) from sales k
    where ${correctivesOf(sql`k`, correctedSale)} and k.rowid <= ${firstRowid}) = 0
    and ${advancesStillTakenOff(correctedSale, firstRowid)} = 0
  from sales t where t.id = s.corrects_sale_id)`;

/** True when the sale `row` is the credit of a receipt made a full invoice, or that credit's
 * replacement. */
export function receiptCreditSql(row: SQL): SQL {
  return sql`(${row}.credits_sale_id is not null or (${row}.replaces_original = 1 and exists(
    select 1 from sales credit where credit.id = ${row}.corrects_sale_id
      and credit.credits_sale_id is not null)))`;
}

/** The correction that closes a reopened bill is filed without its person: whoever closed the bill
 * issued it. */
export function issuedByIdSql(sale: SQL): SQL {
  return sql`coalesce(${sale}.operator_id,
    (select closed_by from bill_reopenings where corrective_sale_id = ${sale}.id))`;
}

/** For a refund a correction gave, the ticket corrected, where staff gave it, even from the payment
 * of an advance that ticket took off; otherwise null. */
function givenThroughTicket(refund: SQL): SQL {
  return sql`(select ic.original_sale_id from invoice_correction_refunds icr
    join invoice_corrections ic on ic.id = icr.invoice_correction_id
    where icr.tender_refund_id = ${refund}.id)`;
}

const receivedMethods = sql`select distinct bp.working_order_id, coalesce(src.method, bp.method) as method, pay.card_last4 as last4
    from bill_payments bp left join bill_payments src on src.id in ${tipSourcesSql(sql`bp.id`)}
    left join payments pay on coalesce(src.method, bp.method) = 'card'
      and pay.bill_payment_id = coalesce(src.id, bp.id) and pay.state in ('captured','refunded','partially_refunded')
    where bp.state = 'received'`;

export function keptTipRelation(inZones?: OrderZoneCondition, open = "[]"): SQL {
  return sql`with shares as (
    ${keptBillShares}
    union all
    select bill, null, closed, 'overpaid', 1, cents from (${overpaidRelation(open)})
  ), bill_methods as (
    ${receivedMethods} and bp.working_order_id in (select working_order_id from shares)
  ), transactions as (
    select k.type as kind, wo.id, wo.id as working_order_id, null as sale_id, null as refund_id,
      k.kept_at as issued_at, coalesce(wo.trusted_opened_at, wo.settled_at, k.kept_at) as opened_at, sr.code || '/' || s.invoice_number as invoice_number, k.type, null as customer_name,
      k.kept_by as operator_id, person.display_name as staff_name, k.amount_cents,
      wo.order_number, wo.bill_number, s.source,
      (wo.status = 'settled' and ${guestHoldAt} is null and not exists(select 1 from bill_reopenings r
        where r.working_order_id = wo.id and r.reopened_by_close = 0)) as closed_at_day_close,
      z.name as zone_name, json_array(wo.id) as scope_order_ids,
      coalesce(nullif(wo.label,''),p.name,${tableNames}) as table_name,
      wo.order_number || ' ' || coalesce(wo.label,'') || ' ' || coalesce(p.name,'') || ' ' ||
        coalesce(${tableNames},'') as order_search,
      (select json_group_array(json_object('method',m.method,'last4',m.last4) order by m.method,m.last4)
        from bill_methods m where m.working_order_id = wo.id) as methods,
      (select group_concat(m.last4,' ') from bill_methods m where m.working_order_id = wo.id) as card_search
    from shares k cross join working_orders wo on wo.id = k.working_order_id
    left join sales s on s.working_order_id = wo.id
    left join invoice_series sr on sr.id = s.series_id
    left join persons person on person.id = k.kept_by
    left join parties p on p.id = wo.party_id left join dining_tables dt on dt.id = wo.delivery_table_id
    left join floor_zones z on z.id = ${VENUE_SERVICE.orderZoneIdSql(sql`wo.id`)}
    where k.position = 1 and k.amount_cents > 0 and (wo.status = 'settled' or k.type = 'overpaid') and ${inZones?.(sql`wo.id`) ?? sql`1`}
  )`;
}

/** How a sale was paid, in the order the search ranks its cards' digits by. */
function tenderMethods(saleId: SQL): SQL {
  return sql`(select distinct t.method, case when t.method = 'card' then p.card_last4 else null end as last4
    from tenders t left join payments p on t.method = 'card'
      and p.state in ('captured','refunded','partially_refunded')
      and ((t.bill_payment_id is not null and p.bill_payment_id = t.bill_payment_id)
        or (t.bill_payment_id is null and p.bill_payment_id is null and p.sale_id = t.sale_id))
    where t.sale_id = ${saleId} order by method, last4)`;
}

/** How those of the sales `ids` that a used tip paid were paid, naming the payment it came from.
 * Within {@link findTransactionsRelation} SQLite refuses this as nested too deep. */
function paidWithTips(tx: Transaction, ids: SQL) {
  const rows = tx.all<{ id: string; methods: string }>(sql`select s.id,
      json_group_array(distinct json_object('method',b.method,'last4',p.card_last4)) as methods
    from sales s join tenders t on t.sale_id =
      coalesce((select original_sale_id from sale_reissues where invoice_sale_id = s.id), s.id)
    join bill_payments b on b.id in ${tipSourcesSql(sql`t.bill_payment_id`)}
      or (b.id = t.bill_payment_id and not ${tipUsedSql(sql`b`)})
    left join payments p on b.method = 'card' and p.bill_payment_id = b.id
      and p.state in ('captured','refunded','partially_refunded')
    where s.id in ${ids} group by s.id having max(b.id <> t.bill_payment_id)`);
  return new Map(rows.map(({ id, methods }) => [`sale:${id}`, methods]));
}

/** The sale a completed refund is shown under: the ticket a correction gave it through, the sale it
 * was paid on, or the receipt or invoice of its payment's bill, never a correction holding it. */
const refundedSale = sql`coalesce(${givenThroughTicket(sql`r`)}, r.sale_id,
  (select b.id from sales b where b.working_order_id = bp.working_order_id
    and (b.corrects_sale_id is null or b.replaces_original = 1)))`;

/** Each column of `transactions`: for a sale's row (`i`), and for a refund's (`r`, its sale `i`). */
const columnsOf = {
  kind: [sql`'sale'`, sql`'refund'`],
  id: [sql`i.id`, sql`r.id`],
  sale_id: [sql`i.id`, sql`i.id`],
  refund_id: [sql`null`, sql`r.id`],
  working_order_id: [sql`i.working_order_id`, sql`i.working_order_id`],
  issued_at: [sql`i.issued_at`, sql`r.completed_at`],
  type: [sql`i.type`, sql`'refund'`],
  operator_id: [sql`i.operator_id`, sql`r.requested_by`],
  staff_name: [
    sql`(select display_name from persons where id = i.operator_id)`,
    sql`(select display_name from persons where id = r.requested_by)`,
  ],
  original_total: [sql`i.original_total`, sql`null`],
  amount_cents: [sql`i.amount_cents`, sql`-(r.applied_amount + r.tip_amount)`],
  order_number: [sql`i.order_number`, sql`i.order_number`],
  zone_name: [sql`i.zone_name`, sql`i.zone_name`],
  scope_order_ids: [sql`i.scope_order_ids`, sql`i.scope_order_ids`],
  table_name: [sql`i.table_name`, sql`i.table_name`],
  tables: [sql`i.tables`, sql`i.tables`],
  guest_name: [sql`i.guest_name`, sql`i.guest_name`],
  methods: [sql`i.methods`, sql`json_array(json_object('method',r.method,'last4',r.last4))`],
  invoice_number: [sql`i.invoice_number`, sql`i.invoice_number`],
  customer_name: [sql`i.customer_name`, sql`i.customer_name`],
  order_search: [sql`i.order_search`, sql`i.order_search`],
  card_search: [sql`i.card_search`, sql`r.last4`],
} satisfies Record<string, [sale: SQL, refund: SQL]>;
type TransactionColumn = keyof typeof columnsOf;

// A payment taken after reopening can have no tender on the original receipt.
const reclosed = sql`exists(select 1 from bill_reopenings br
  where br.working_order_id = original.working_order_id and br.closed_at is not null)`;
export const reclosedTotal = sql`(select v.restated_total from bill_reopenings br
  join sales v on v.id = br.corrective_sale_id
  where br.working_order_id = original.working_order_id and v.restated_total is not null
  order by br.rowid desc limit 1)`;

export const paidOrIssued = sql`coalesce((select settled_at from sale_settlements where sale_id = s.id), s.issued_at)`;

/** `saleIds` narrows to those sales, and `refunds` to the refunds it is true of (`r`), whose sales
 * must then be among them. SQLite works out every column `transactions` names for every row, so a
 * read over many sales names only the `columns` it uses. */
export function findTransactionsRelation(
  inZones?: OrderZoneCondition,
  {
    saleIds,
    refunds = sql`1`,
    byPayment = false,
    place,
    columns = Object.keys(columnsOf) as TransactionColumn[],
  }: {
    place?: Place;
    saleIds?: SQL;
    refunds?: SQL;
    byPayment?: boolean;
    columns?: TransactionColumn[];
  } = {},
): SQL {
  const own = sql`coalesce(s.working_order_id,
    (select case when count(*) = 1 then min(so.order_id) end from scope_orders so
      where so.sale_id = s.id))`;
  const methods = tenderMethods(sql`original.id`);
  const ways = columns.includes("methods")
    ? sql`(select method, last4 from ${methods}
        union select method, last4 from (${receivedMethods} and bp.working_order_id = original.working_order_id
          and not exists(select 1 from bill_advances ba where ba.bill_payment_id = bp.id))
        where ${reclosed} order by method, last4)`
    : methods;
  const distinctLabels = (label: SQL) => sql`(select group_concat(o.name, ', ') from
    (select distinct ${label} as name from order_labels where sale_id = s.id order by name) o)`;
  // SQLite counts every table of a `with` block again wherever the block is read, used or not, and
  // refuses a statement past 1000 as "nested too deep".
  const named = (name: TransactionColumn, value: SQL) =>
    sql`${columns.includes(name) ? value : sql`null`} as ${sql.identifier(name)}`;
  const pick = (row: 0 | 1) =>
    sql.join(
      columns.map((name) => sql`${columnsOf[name][row]} as ${sql.identifier(name)}`),
      sql`, `,
    );
  return sql`${scopeRelation(saleIds)}, order_labels as (
    select so.sale_id, wo.id as order_id, wo.order_number, wo.label, p.name as party_name,
      ${tableNames} as table_names, coalesce(p.name, wo.bill_name,
        (select c.name from collection_schedule c where c.order_id = wo.id)) as guest_name
    from scope_orders so join working_orders wo on wo.id = so.order_id
    left join parties p on p.id = wo.party_id left join dining_tables dt on dt.id = wo.delivery_table_id
  ), invoices as (
    select s.id, s.working_order_id, ${byPayment ? paidOrIssued : sql`s.issued_at`} as issued_at,
      sr.code || '/' || s.invoice_number as invoice_number,
      ${named(
        "type",
        sql`case when ${receiptCreditSql(sql`s`)} then 'receipt-credit'
        when s.replaces_original = 1 and s.counterparty_tax_id is not null
          then 'full-replacement'
        when s.replaces_original = 1 then 'replacement'
        when s.corrects_sale_id is not null
          then case when s.counterparty_tax_id is not null then 'full-' else '' end
            || case when ${leavesNoMealSql} then 'cancellation' else 'correction' end
        when s.counterparty_tax_id is not null then 'full-invoice' else 'sale' end`,
      )},
      ${named(
        "customer_name",
        sql`(select latest.counterparty_legal_name from sales latest
        where latest.id = ${latestVersionIdSql(sql`s.id`)})`,
      )}, ${issuedByIdSql(sql`s`)} as operator_id,
      original.total as original_total, coalesce(${reclosedTotal}, s.total) as amount_cents,
      ${named("order_number", sql`(select order_number from working_orders where id = ${own})`)},
      ${named("zone_name", sql`(select name from floor_zones where id = ${VENUE_SERVICE.orderZoneIdSql(own)})`)},
      ${named(
        "scope_order_ids",
        sql`(select json_group_array(so.order_id) from
        (select order_id from scope_orders where sale_id = s.id order by order_id) so)`,
      )},
      ${named("table_name", distinctLabels(sql`coalesce(nullif(label,''),party_name,table_names)`))},
      ${named("tables", distinctLabels(sql`table_names`))}, ${named("guest_name", distinctLabels(sql`guest_name`))},
      ${named(
        "order_search",
        sql`(select group_concat(o.order_number || ' ' || coalesce(o.label,'') || ' ' || coalesce(o.party_name,'') || ' ' || coalesce(o.table_names,''), ' ')
        from order_labels o where o.sale_id = s.id)`,
      )},
      ${named(
        "methods",
        sql`(select json_group_array(json_object('method',m.method,'last4',m.last4)) from
        ${ways} m)`,
      )},
      ${named("card_search", sql`(select group_concat(m.last4,' ') from ${ways} m)`)},
      (s.corrects_sale_id is not null or s.counterparty_tax_id is not null
        or s.credits_sale_id is not null
        or exists(select 1 from sale_settlements ss where ss.sale_id = s.id)) as listed
    from sales s join invoice_series sr on sr.id = s.series_id
    left join sale_reissues ri on ri.invoice_sale_id = s.id
    join sales original on original.id = coalesce(ri.original_sale_id, s.id)
    where ${scopeCondition(inZones, place)}
      and not exists(select 1 from sale_voids v where v.sale_id = s.id)
      ${saleIds === undefined ? sql`` : sql`and s.id in ${saleIds}`}
  ), refund_rows as (
    select r.*, ${refundedSale} as invoice_id, (select p.card_last4 from payments p
      where p.provider = r.provider and p.payment_ref = r.provider_payment_ref) as last4
    from refunds r left join bill_payments bp on bp.id = r.bill_payment_id
    where r.state = 'completed' and not ${tipUsedSql(sql`r`)} and ${refunds}
  ), transactions as (
    select ${pick(0)} from invoices i where i.listed
    union all
    select ${pick(1)} from refund_rows r join invoices i on i.id = r.invoice_id
    where i.listed or r.bill_payment_id is not null
  )`;
}

// With no correction the sum is NULL, so a free receipt is not cancelled.
const correctedToZero = sql`s.total + (select sum(k.total) from sales k where ${correctivesOf(sql`k`, sql`s.id`)}) = 0`;
const noMealLeft = sql`${advancesStillTakenOff(sql`s.id`)} = 0`;
const cancelledSale = sql`(${correctedToZero} and ${noMealLeft})`;

/** True of a sale's own row `r`, never a refund's, when its sale `s` meets `holds`. Reading `r.type`
 * instead works out, for every correction, whether it cancels its bill. */
const saleWhere = (holds: SQL) =>
  sql`r.kind = 'sale' and exists(select 1 from sales s where s.id = r.sale_id and ${holds})`;
const isOriginal = sql`s.corrects_sale_id is null and s.credits_sale_id is null`;

/** The kinds {@link filtered} finds without reading `r.type`. */
const UNTYPED = ["bills", "paid", "cancelled", "deferred", "corrective", "full-invoice", "refund"];
const typeIfRead = (query?: TransactionsQuery): "type"[] =>
  query?.type === undefined || UNTYPED.includes(query.type) ? [] : ["type"];

function filtered(query: TransactionsQuery, dates: DateWindow, clock: BusinessDayClock): SQL {
  const clauses = [sql`1`];
  if (query.type === "overpaid" && (query.zoneId || query.departmentId))
    clauses.push(orderAtPlace(sql`r.working_order_id`, query));
  if (dates !== null) {
    // The Overpaid list shows, and is found by, business days.
    clauses.push(
      query.type === "overpaid"
        ? sql`(r.opened_at >= ${businessDayBounds(clock, dates.from).startAt}
            and r.opened_at < ${businessDayBounds(clock, dates.to).endAt})`
        : sql`(r.issued_at >= ${dates.startAt} and r.issued_at < ${dates.endAt})`,
    );
  }
  if (query.type === "corrective") clauses.push(saleWhere(sql`not (${isOriginal})`));
  else if (query.type === "full-invoice")
    clauses.push(saleWhere(sql`${isOriginal} and s.counterparty_tax_id is not null`));
  else if (query.type === "refund") clauses.push(sql`r.kind = 'refund'`);
  else if (query.type === "bills") clauses.push(sql`r.kind = 'sale'`);
  else if (query.type === "paid")
    clauses.push(sql`${saleWhere(isOriginal)}
      and exists(select 1 from sale_settlements ss where ss.sale_id = r.sale_id)
      and not exists(select 1 from deferred_closures dc where dc.sale_id = r.sale_id)
      and not exists(select 1 from sales s where s.id = r.sale_id and ${cancelledSale})`);
  else if (query.type === "cancelled")
    clauses.push(saleWhere(sql`${isOriginal} and ${cancelledSale}`));
  else if (query.type === "deferred")
    clauses.push(sql`r.kind = 'sale' and exists(
      select 1 from deferred_closures dc where dc.sale_id = r.sale_id)`);
  else if (query.type !== undefined && query.type !== "overpaid")
    clauses.push(sql`r.type = ${query.type}`);
  if (query.staffId !== undefined)
    clauses.push(
      query.type === "overpaid"
        ? sql`r.working_order_id in (select kb.working_order_id from bill_kept_tips kk
            join bill_payments kb on kb.id = kk.bill_payment_id where kk.kept_by = ${query.staffId})`
        : sql`r.operator_id = ${query.staffId}`,
    );
  return sql.join(clauses, sql` and `);
}

type PageKey = {
  id: string;
  kind: RawTransaction["kind"];
  saleId: string | null;
  amountMatch: TransactionRow["amountMatch"];
};

/** The ids of a JSON array that SQLite wrote. */
export const savedIdSet = (json: string) => sql`(select value from json_each(${json}))`;

export const idSet = (ids: readonly unknown[]) => savedIdSet(JSON.stringify(ids));

export const MOST_FOUND = 1_000;
/** A little over `MOST_FOUND`, so that one read is usually enough to see that there are more. */
const FOUND_BATCH = 1_100;

/** How a row `r` of `transactions` has the amount typed: `amount`, `payment` or null. */
const amountMatchOf = (cents: number, overpaid: boolean) =>
  sql`case when abs(r.amount_cents) = ${cents} then 'amount'
    ${overpaid ? sql`when r.type = 'tip' and r.amount_cents - coalesce((select amount from reversed where working_order_id=r.working_order_id),0) = ${cents} then 'amount'` : sql``}
    when ${
      overpaid
        ? sql`exists(select 1 from bill_payments bp
      where bp.working_order_id = r.working_order_id and bp.state = 'received'
        and ${receivedBeforeTip(sql`bp`)} + bp.tip = ${cents})`
        : sql`abs(r.original_total) = ${cents} then 'payment'
      when r.refund_id is null and exists(select 1 from tenders t
      where t.sale_id = r.sale_id and t.amount = ${cents})`
    } then 'payment' end`;

/** False of a row `r` that only belongs to the same visit as what the amount typed found. */
const listedFor = (found: FoundSales | undefined, amountMatch: SQL) =>
  found?.cardSales
    ? sql`(r.kind='refund' or not exists(
        select 1 from invoice_scope g join bill_advances a on a.advance_sale_id=g.source_sale_id where g.sale_id=r.sale_id) or r.sale_id in ${found.cardSales} or ${amountMatch} is not null)`
    : found?.unlessAmount === undefined
      ? sql`1`
      : sql`(r.sale_id in ${found.unlessAmount} or ${amountMatch} is not null)`;

/** The newest `MOST_FOUND` rows of what was found, those at the table named first.
 * What is not listed, such as a row of a hidden zone, is left out before the cut, so it neither
 * takes a place nor counts. */
async function newestFound(
  tx: Transaction,
  found: FoundSales | undefined,
  amountMatch: SQL,
  byPayment: boolean,
  inZones?: OrderZoneCondition,
  filter: SQL = sql`1`,
  query?: TransactionsQuery,
  times?: SQL,
  recentRefunds?: SQL,
  named?: NamedTable,
) {
  const exact = found?.exact ?? [];
  const paid = query?.type === "paid";
  const staff = query?.staffId;
  const cents = found?.directCents;
  const matches = !found
    ? sql`1`
    : cents === undefined
      ? sql`candidate.id in ${found.all}`
      : sql`(abs(candidate.total)=${cents} or candidate.id in ${found.all} or candidate.id in (select sale_id from tenders where amount=${cents}))`;
  const eligible = eligibleSale(query ?? {}, inZones);
  const candidates = sql`select candidate.id as id, candidate.id as sale_id,
      ${byPayment ? sql`coalesce(ss.settled_at,candidate.issued_at)` : sql`candidate.issued_at`} as at
    from sales candidate ${paid ? sql`join` : sql`left join`} sale_settlements ss on ss.sale_id=candidate.id
    where ${eligible} and ${matches}
      ${staff ? sql`and ${issuedByIdSql(sql`candidate`)} = ${staff}` : sql.empty()}
    ${
      paid
        ? sql.empty()
        : sql`union all select r.id, candidate.id, r.completed_at from refunds r
      left join bill_payments bp on bp.id = r.bill_payment_id
      join sales candidate on candidate.id=${refundedSale}
      where r.state = 'completed' and ${eligible}
        ${recentRefunds ? sql`and r.id in ${recentRefunds}` : sql.empty()}
        ${staff ? sql`and r.requested_by = ${staff}` : sql.empty()}
        ${found ? sql`and candidate.id in ${found.all}` : sql.empty()}`
    }`;
  const kept: { id: string; sale_id: string }[] = [];
  for (let read = 0; kept.length <= MOST_FOUND; read += FOUND_BATCH) {
    const { rows } = await tx.execute<{ id: string; sale_id: string }>(sql`
      select * from (${candidates}) ${times ? sql`where at in ${times}` : sql.empty()}
      order by ${named ? sql`sale_id in ${named.sales} desc,` : sql.empty()} at desc, id desc limit ${FOUND_BATCH} offset ${read}`);
    const { rows: shown } = await tx.execute<{ id: string }>(
      sql`${findTransactionsRelation(inZones, {
        ...(query ? { place: query } : {}),
        saleIds: idSet(rows.map((row) => row.sale_id)),
        refunds: paid ? sql`0` : sql`r.id in ${idSet(rows.map((row) => row.id))}`,
        columns: [
          "id",
          "sale_id",
          "refund_id",
          "original_total",
          "amount_cents",
          "kind",
          "operator_id",
          ...typeIfRead(query),
        ],
      })} select r.id from transactions r where ${listedFor(found, amountMatch)} and ${filter}`,
    );
    const listed = new Set(shown.map((row) => row.id));
    kept.push(...rows.filter((row) => listed.has(row.id)));
    if (rows.length < FOUND_BATCH) break;
  }
  const newest = kept.slice(0, MOST_FOUND);
  return {
    more: kept.length > MOST_FOUND,
    saleIds: idSet([...newest.map((row) => row.sale_id), ...exact]),
    kept: sql`(r.id in ${idSet(newest.map((row) => row.id))} or r.sale_id in ${idSet(exact)})`,
  };
}

/** The sales issued and the refunds completed within `dates`, and those refunds' sales; with `of`,
 * only the sales among those. The ids are
 * read first: folded into the main statement, they use up much of the room left before SQLite
 * refuses it as "subqueries nested too deep". */
async function idsWithin(
  tx: Transaction,
  { startAt, endAt }: NonNullable<DateWindow>,
  byPayment: boolean,
  of?: SQL,
) {
  const refunds = sql`r.completed_at >= ${startAt} and r.completed_at < ${endAt}`;
  const ids = sql`select id from sales where issued_at >= ${startAt} and issued_at < ${endAt}
    ${byPayment ? sql`union select sale_id from sale_settlements where settled_at >= ${startAt} and settled_at < ${endAt}` : sql``}
    union select ${refundedSale} from refunds r left join bill_payments bp on bp.id = r.bill_payment_id
      where r.state = 'completed' and ${refunds}`;
  const { rows } = await tx.execute<{ id: string | null }>(
    of === undefined ? ids : sql`select id from (${ids}) where id in ${of}`,
  );
  return { refunds, saleIds: idSet(rows.map(({ id }) => id)) };
}

type RawTransaction = {
  id: string;
  kind: "sale" | "refund" | "tip" | "overpaid";
  sale_id: string | null;
  refund_id: string | null;
  working_order_id: string | null;
  issued_at: string;
  opened_at: string | null;
  invoice_number: string | null;
  type: TransactionRow["type"];
  table_name: string | null;
  tables: string | null;
  guest_name: string | null;
  customer_name: string | null;
  operator_id: string | null;
  staff_name: string | null;
  amount_cents: string;
  bill_number: number | null;
  source: string | null;
  closed_at_day_close: number | null;
  order_number: number | null;
  zone_name: string | null;
  scope_order_ids: string;
  methods: string;
};

async function tipHistory(tx: Transaction, ids: string[]) {
  const history = new Map<string, KeptTipShare[]>();
  const shares = await keptTipShares(tx, ids);
  if (!shares.length) return history;
  const people = shares.flatMap((s) => [
    s.keptBy,
    ...s.reversals.flatMap((r) => r.refund.requestedBy ?? []),
  ]);
  const names = await billStaffNames(tx, people);
  for (const share of shares) {
    const entries = history.get(share.id) ?? [];
    entries.push({
      paymentId: share.paymentId,
      amount: centsToDecimal(share.amount),
      remaining: centsToDecimal(share.remaining),
      refundable: centsToDecimal(share.blocked ? 0 : share.remaining),
      pending: centsToDecimal(share.pending),
      keptAt: share.keptAt,
      keptBy: names.get(share.keptBy)!,
      refunds: share.reversals
        .filter(({ refund }) => !isTipUsed(refund))
        .map(({ refund, amount }) => ({
          amount: centsToDecimal(amount),
          method: refund.method,
          ...(refund.requestedBy !== null && { by: names.get(refund.requestedBy)! }),
          at: refund.completedAt!,
        })),
    });
    history.set(share.id, entries);
  }
  return history;
}

/** Those of `saleIds`, each a receipt or a full invoice and none a corrective, that have a
 * correction and nothing of their meal left ({@link cancelledSale}). Two reads, so the lines are read only
 * for sales standing at zero. */
async function cancelledIds(tx: Transaction, saleIds: string[]): Promise<Set<string>> {
  let ids = saleIds;
  for (const holds of [correctedToZero, noMealLeft]) {
    if (ids.length === 0) break;
    const { rows } = await tx.execute<{ id: string }>(sql`select s.id from sales s
      where s.id in ${idSet(ids)} and ${holds}`);
    ids = rows.map((row) => row.id);
  }
  return new Set(ids);
}

/** `found`, when the list of customers answered, takes the place of matching the words here; it is
 * never given for the kind Overpaid. */
export async function readFindTransactions(
  tx: Transaction,
  query: TransactionsQuery,
  inZones?: OrderZoneCondition,
  found?: FoundSales,
  now: Date = new Date(),
  named?: NamedTable,
): Promise<TransactionsPage> {
  return readMixedTransactions<never>(tx, query, inZones, found, now, [], false, named);
}

export async function readMixedTransactions<
  T extends {
    transactionId: string;
    issuedAt: string;
    exact?: boolean;
    atTable?: boolean;
    bill?: { saleId?: string };
    replacesSale?: string | undefined;
  },
>(
  tx: Transaction,
  query: TransactionsQuery,
  inZones: OrderZoneCondition | undefined,
  found: FoundSales | undefined,
  now: Date,
  open: T[],
  limitPayments = false,
  named?: NamedTable,
): Promise<Omit<TransactionsPage, "rows"> & { rows: (TransactionRow | T)[] }> {
  const byPayment =
    query.type === "all" ||
    query.type === "bills" ||
    query.type === "paid" ||
    query.type === "cancelled" ||
    query.type === "deferred";
  const newestFirst = query.type !== undefined;
  const mixed = query.type === "all" || query.type === "bills";
  if (query.type === "all") {
    query = { ...query };
    delete query.type;
  }
  const clock = await readVenueClock(tx);
  const near = timeSearch(query.q, clock.timeZone);
  const anyDate = (found !== undefined || near !== undefined) && query.dates.preset === "unchosen";
  const dates = resolveFindBillDates(clock, anyDate ? { preset: "any" } : query.dates, now);
  const amount = amountSearchCents(query.q);
  if (
    found &&
    amount &&
    (mixed || query.type === "paid" || query.type === "full-invoice" || query.type === "sale")
  ) {
    const { rows } = await tx.execute<{ id: string }>(sql`
      with reopened as (
        select distinct original.id from bill_reopenings br
        join sales original on original.working_order_id = br.working_order_id
        where br.closed_at is not null and (original.total = ${amount.cents} or ${reclosedTotal} = ${amount.cents})
      )
      select value as id from ${found.all} union select id from reopened
      union select invoice_sale_id from sale_reissues where original_sale_id in reopened`);
    found = { ...found, all: idSet(rows.map(({ id }) => id)) };
  }
  const overpaid = query.type === "overpaid";
  const amountMatch = amount === null ? sql`null` : amountMatchOf(amount.cents, overpaid);
  const excess = overpaid ? keptTipRelation(inZones, await openExcess(tx, clock, now)) : undefined;
  let filter = filtered(query, dates, clock);
  if (query.type === "paid") {
    // A reprint can leave a balance despite the original settlement. A later refund
    // has its own row and does not undo the payment history.
    const { rows } = await tx.execute<{ id: string }>(sql`
      select original.id from sales original join (
        select working_order_id, count(*) > count(closed_at) as still_open
        from bill_reopenings group by working_order_id
      ) br on br.working_order_id = original.working_order_id
      where br.still_open or ${reclosedTotal} >
        (select coalesce(sum(t.amount - t.tip_amount), 0) from tenders t where t.sale_id = original.id)
        + (select coalesce(sum(bp.applied), 0) from bill_payments bp
          where bp.working_order_id = original.working_order_id and bp.state = 'received'
          and not exists(select 1 from tenders t where t.bill_payment_id = bp.id)
          and not exists(select 1 from bill_advances a where a.bill_payment_id = bp.id))`);
    filter = sql`${filter} and r.sale_id not in ${idSet(rows.map(({ id }) => id))}`;
  }
  let times: SQL | undefined;
  let recentRefunds: SQL | undefined;
  let moreRefunds = false;
  if (near && !dates && (query.type === "refund" || (mixed && !query.type))) {
    const { rows } = await tx.execute<{ id: string; at: string }>(sql`
      select r.id,r.completed_at as at from refunds r left join bill_payments bp on bp.id=r.bill_payment_id
      where r.state='completed' and ${refundedSale} is not null
      ${query.staffId ? sql`and r.requested_by=${query.staffId}` : sql.empty()}
      ${inZones ? sql`and ${saleScopeInZones(refundedSale, inZones)}` : sql.empty()}
      ${query.zoneId || query.departmentId ? sql`and ${saleAtPlace(refundedSale, query)}` : sql.empty()}
      order by r.completed_at desc,r.id desc limit ${MOST_FOUND + 1}`);
    moreRefunds = rows.length > MOST_FOUND;
    recentRefunds = idSet(
      rows
        .slice(0, MOST_FOUND)
        .filter((row) => near(row.at))
        .map((row) => row.id),
    );
  }
  if (near && !(recentRefunds && query.type === "refund")) {
    const source = excess
      ? sql`${excess} select issued_at as at from transactions`
      : query.type === "refund"
        ? sql`select completed_at as at from refunds where state='completed'`
        : sql`select ${byPayment ? paidOrIssued : sql`s.issued_at`} as at from sales s
          union all select completed_at from refunds where state = 'completed'`;
    const { rows } = await tx.execute<{ at: string }>(sql`select distinct at from (${source})
      ${dates && !overpaid ? sql`where at >= ${dates.startAt} and at < ${dates.endAt}` : sql.empty()}`);
    times = idSet(rows.map(({ at }) => at).filter(near));
  }
  const newest =
    dates === null &&
    (mixed || query.type === "paid"
      ? near || found || !query.q
      : found && query.type === undefined && query.staffId === undefined)
      ? await newestFound(
          tx,
          found,
          amountMatch,
          byPayment,
          inZones,
          filter,
          query,
          times,
          recentRefunds,
          named,
        )
      : undefined;
  const words =
    found !== undefined
      ? found.rank
      : near || query.q === ""
        ? sql`0`
        : sql`waitron_search_rank(${query.q},r.invoice_number,r.customer_name,r.order_search,r.card_search)`;
  // Rank keys are never negative, so -1 puts amount matches first; 1e18 puts them after every word.
  const rank =
    amount === null || (found !== undefined && !amount.strong)
      ? sql`m.word_rank`
      : found !== undefined
        ? sql`case when m.word_rank < 2 then m.word_rank when m.amount_match is not null then 2 else 3 end`
        : amount.strong
          ? sql`case when m.amount_match is not null then -1 else m.word_rank end`
          : sql`coalesce(m.word_rank, case when m.amount_match is not null then 1e18 end)`;
  let saleIds = newest?.saleIds ?? found?.all;
  if (query.type === "refund" && !dates) {
    const { rows } = await tx.execute<{ id: string }>(sql`
      select ${refundedSale} as id from refunds r left join bill_payments bp on bp.id=r.bill_payment_id
      where r.state='completed' ${recentRefunds ? sql`and r.id in ${recentRefunds}` : sql.empty()} ${saleIds ? sql`and ${refundedSale} in ${saleIds}` : sql.empty()}`);
    saleIds = idSet(rows.map((row) => row.id));
  }
  const relation = excess
    ? excess
    : findTransactionsRelation(inZones, {
        place: query,
        byPayment,
        ...(recentRefunds ? { refunds: sql`r.id in ${recentRefunds}` } : {}),
        ...(dates !== null ? await idsWithin(tx, dates, byPayment, found?.all) : { saleIds }),
        columns: [
          "kind",
          "id",
          "sale_id",
          "refund_id",
          "issued_at",
          "original_total",
          "amount_cents",
          "operator_id",
          ...typeIfRead(query),
          ...(near || query.q === "" || found !== undefined
            ? []
            : ([
                "invoice_number",
                "customer_name",
                "order_search",
                "card_search",
                "order_number",
              ] as const)),
        ],
      });
  const reversed =
    overpaid && amount !== null
      ? sql`, reversed as materialized (
    select bp.working_order_id,sum(f.kept_tip_amount) as amount from refunds f
    left join tenders t on t.id = f.tender_id
    join bill_payments bp on bp.id = coalesce(f.bill_payment_id,t.bill_payment_id)
    where f.state <> 'failed' and f.kept_tip_amount > 0 group by bp.working_order_id
  )`
      : sql``;
  const exact =
    !newestFirst || !query.q || near
      ? sql`0`
      : found
        ? sql`r.sale_id in ${idSet(found.exact)}`
        : sql`coalesce(cast(r.order_number as text) = ${query.q} or
        lower(r.invoice_number) = lower(${query.q}) or
        substr(r.invoice_number, instr(r.invoice_number, '/') + 1) = ${query.q}, 0)`;
  const atTable = sql`m.sale_id in ${named?.sales ?? idSet([])}`;
  const extras = open.flatMap((row, i) =>
    dates && (row.issuedAt < dates.startAt || row.issuedAt >= dates.endAt)
      ? []
      : [
          {
            i,
            at: row.issuedAt,
            key: row.transactionId,
            sale: row.bill?.saleId ?? row.replacesSale,
            rank: row.exact ? 0 : row.atTable ? 1 : 2,
          },
        ],
  );
  const { rows: counted } = await tx.execute<{
    total: number;
    page: string;
  }>(sql`${relation}${reversed},
    live as (select value ->> '$.i' as i, value ->> '$.at' as at, value ->> '$.key' as key,
      value ->> '$.sale' as sale,value ->> '$.rank' as rank from json_each(${JSON.stringify(extras)})),
    matched as (
      select r.id, r.kind, r.sale_id, ${overpaid ? sql`r.opened_at` : sql`r.issued_at`} as listed_at, ${exact} as exact_number, ${words} as word_rank, ${amountMatch} as amount_match
      from transactions r where ${filter} ${times ? sql`and r.issued_at in ${times}` : sql.empty()} and ${newest?.kept ?? listedFor(found, amountMatch)}),
    found as materialized (
      select m.id, m.kind, m.sale_id, m.listed_at, m.amount_match, ${newestFirst ? sql`case when m.exact_number then 0 when ${atTable} then 1 else 2 end` : found ? sql`case when m.word_rank >= 2 and ${atTable} then 1.5 else ${rank} end` : rank} as search_rank
      from matched m where ${rank} is not null
      and (m.kind <> 'sale' or not exists(select 1 from live where sale=m.sale_id))
      union all select key, 'live', i, at, null, rank from live)
    select (select count(*) from found) as total, (select json_group_array(json_object(
        'id', p.id, 'kind', p.kind, 'saleId', p.sale_id, 'amountMatch', p.amount_match)) ${limitPayments ? sql`filter (where p.position <= ${MOST_FOUND} or p.search_rank=0)` : sql.empty()} from (
      select * ${limitPayments ? sql`,row_number() over (order by search_rank = 1 desc, listed_at desc, kind desc, id desc) as position` : sql.empty()}
      from found order by search_rank, listed_at desc, kind desc, id desc
      ${limitPayments ? sql.empty() : sql`limit ${50} offset ${query.page * 50}`}) p) as page`);
  const kept = JSON.parse(counted[0]!.page) as (PageKey | { kind: "live"; saleId: number })[];
  const keys = limitPayments ? kept.slice(query.page * 50, (query.page + 1) * 50) : kept;
  const total = limitPayments ? kept.length : counted[0]!.total;
  const page = keys.filter((key) => key.kind !== "live");
  const listed = idSet(page.map(({ id }) => id));
  const fromTips = paidWithTips(tx, idSet(page.map(({ saleId }) => saleId)));
  const { rows: built } = await tx.execute<RawTransaction>(sql`${
    overpaid
      ? relation
      : findTransactionsRelation(inZones, {
          byPayment,
          saleIds: idSet(page.map(({ saleId }) => saleId)),
          refunds: sql`r.id in ${listed}`,
        })
  }
    select r.id,r.kind,r.sale_id,r.refund_id,r.working_order_id,r.issued_at,r.invoice_number,r.type,r.table_name,
      ${overpaid ? sql`null as tables,null as guest_name` : sql`r.tables,r.guest_name`},r.customer_name,
      r.operator_id,r.staff_name,cast(r.amount_cents as text) as amount_cents,r.order_number,r.zone_name,
      ${overpaid ? sql`r.opened_at,r.bill_number,r.source,r.closed_at_day_close` : sql`null as opened_at,null as bill_number,null as source,null as closed_at_day_close`},
      r.scope_order_ids,r.methods
    from transactions r where r.id in ${listed}`);
  const byKey = new Map(built.map((row) => [`${row.kind}:${row.id}`, row]));
  const rows = page.map(({ id, kind, amountMatch }) => ({
    ...byKey.get(`${kind}:${id}`)!,
    amount_match: amountMatch,
    ...(fromTips.has(`${kind}:${id}`) && { methods: fromTips.get(`${kind}:${id}`)! }),
  }));
  const history = await tipHistory(
    tx,
    rows.filter((row) => row.type === "tip").map((row) => row.id),
  );
  const cancelled = await cancelledIds(
    tx,
    rows.filter((row) => row.type === "sale" || row.type === "full-invoice").map((row) => row.id),
  );
  const projected: TransactionRow[] = rows.map((row) => ({
    ...(row.opened_at === null
      ? {}
      : {
          billNumber: row.bill_number,
          businessDay: businessDayAt(clock, new Date(row.opened_at)),
        }),
    ...(row.type === "tip" ? { keptTips: history.get(row.id)! } : {}),
    ...(cancelled.has(row.id) ? { cancelled: true as const } : {}),
    transactionId: `${row.kind}:${row.id}`,
    refundId: row.refund_id,
    saleId: row.sale_id,
    workingOrderId: row.working_order_id,
    orderNumber: row.order_number,
    zoneName: row.zone_name,
    scopeOrderIds: JSON.parse(row.scope_order_ids) as string[],
    issuedAt: row.issued_at,
    ...(row.type === "overpaid"
      ? {
          ...(row.closed_at_day_close === 1 && { closedAtDayClose: true as const }),
          ...(row.source === "business_day_close" && { issuedAtDayClose: true as const }),
        }
      : {}),
    invoiceNumber: row.invoice_number,
    type: row.type,
    tableName: row.table_name,
    ...(row.tables === null ? {} : { tables: row.tables }),
    ...(row.guest_name === null ? {} : { guestName: row.guest_name }),
    customerName: row.customer_name,
    methods: JSON.parse(row.methods) as TransactionRow["methods"],
    staff: row.operator_id === null ? null : { id: row.operator_id, name: row.staff_name },
    amount: rawCentsToDecimal(row.amount_cents),
    amountMatch: row.amount_match,
  }));
  let index = 0;
  return {
    rows: keys.map((key) => (key.kind === "live" ? open[key.saleId]! : projected[index++]!)),
    total,
    ...(moreRefunds || newest?.more || (limitPayments && counted[0]!.total > MOST_FOUND)
      ? { more: true as const }
      : {}),
    page: query.page,
    pageSize: 50,
    dates,
  };
}

/** The place Find a bill's list of sales gives each of `saleIds`, in one read; a voided sale, or an
 * id naming no sale, has no entry. */
export async function readSalePlaces(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<Map<string, SalePlace>> {
  if (saleIds.length === 0) return new Map();
  const ids = idSet(saleIds);
  const { rows } = await tx.execute<{
    id: string;
    table_name: string | null;
    order_number: number | null;
    zone_name: string | null;
    customer_name: string | null;
  }>(sql`${findTransactionsRelation(undefined, { saleIds: ids })}
    select id, table_name, order_number, zone_name, customer_name from invoices`);
  return new Map(
    rows.map((row) => [
      row.id,
      {
        tableName: row.table_name,
        orderNumber: row.order_number,
        zoneName: row.zone_name,
        customerName: row.customer_name,
      },
    ]),
  );
}

export async function resolveTransactionScope(
  tx: Transaction,
  saleId: string,
): Promise<{ workingOrderIds: string[] }> {
  const { rows } = await tx.execute<{ order_ids: string }>(sql`${scopeRelation(sql`(${saleId})`)}
    select (select json_group_array(o.order_id) from
      (select order_id from scope_orders where sale_id=s.id order by order_id) o) as order_ids
    from sales s
    where s.id=${saleId} and ${scopeCondition()}`);
  if (rows.length === 0) throw new AppError("sale.not_found", { saleId });
  return { workingOrderIds: JSON.parse(rows[0]!.order_ids) as string[] };
}
