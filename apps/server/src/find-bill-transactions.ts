import { reopenedBillMoney } from "./reopened-bill-money.js";
import { undecidedCentsSql } from "./closed-bill-money.js";
import { billStaffNames, keptTipShares } from "./kept-tip-shares.js";
import { sql, type SQL } from "drizzle-orm";
import { receivedBeforeTip, correctivesOf, readVenueClock, type Transaction } from "@waitron/db";
import {
  businessDayAt,
  centsToDecimal,
  AppError,
  rawCentsToDecimal,
  stringToCents,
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
function scopeRelation(saleIds?: SQL): SQL {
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

function scopeCondition(inZones?: OrderZoneCondition): SQL {
  // Every source matters: allowing one order must not reveal another order's invoice facts.
  return sql`not exists(select 1 from scope_orders so
    where so.sale_id = s.id and not (${inZones?.(sql`so.order_id`) ?? sql`1`}))`;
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

/** True when the corrective `s` takes the sale it corrects to zero, by the rule `takesToZero` uses
 * for the printed document: that sale's stored total plus each corrective of it written no later
 * than `s`. */
export const leavesNothingOwing = sql`(select t.total + (
    select coalesce(sum(k.total), 0) from sales k
    where ${correctivesOf(sql`k`, sql`case when t.replaces_original = 1 then t.corrects_sale_id else t.id end`)}
      and k.rowid <= s.rowid)
  from sales t where t.id = s.corrects_sale_id) = 0`;

/** True when the sale `row` is the credit of a receipt made a full invoice, or that credit's
 * replacement. */
export function receiptCreditSql(row: SQL): SQL {
  return sql`(${row}.credits_sale_id is not null or (${row}.replaces_original = 1 and exists(
    select 1 from sales credit where credit.id = ${row}.corrects_sale_id
      and credit.credits_sale_id is not null)))`;
}

/** For a refund a correction gave, the ticket corrected, where staff gave it, even from the payment
 * of an advance that ticket took off; otherwise null. */
function givenThroughTicket(refund: SQL): SQL {
  return sql`(select ic.original_sale_id from invoice_correction_refunds icr
    join invoice_corrections ic on ic.id = icr.invoice_correction_id
    where icr.tender_refund_id = ${refund}.id)`;
}

const tableNames = sql`coalesce((select group_concat(j.value, ', ') from json_each(p.table_names) j),
        (select group_concat(d.label, ', ') from party_tables pt join dining_tables d on d.id = pt.table_id
          where pt.party_id = wo.party_id), dt.label, wo.delivery_table_label)`;

async function openExcess(tx: Transaction) {
  const { rows } = await tx.execute<{ bill: string }>(sql`
    select distinct bp.working_order_id as bill from bill_payments bp
    join bill_reopenings br on br.working_order_id = bp.working_order_id
    where bp.held > 0 and bp.state = 'received' and br.closed_at is null`);
  const money = await reopenedBillMoney(
    tx,
    rows.map(({ bill }) => bill),
  );
  return JSON.stringify([...money].map(([id, { owed }]) => ({ id, cents: -owed })));
}

export function keptTipRelation(inZones?: OrderZoneCondition, open = "[]"): SQL {
  return sql`with shares as (
    select bp.working_order_id, k.kept_by, k.kept_at, 'tip' as type,
      row_number() over (partition by bp.working_order_id order by k.kept_at desc,k.rowid desc) as position,
      sum(k.amount) over (partition by bp.working_order_id) as amount_cents
    from bill_kept_tips k cross join bill_payments bp on bp.id = k.bill_payment_id
    union all
    select wo.id, null, coalesce(wo.settled_at, br.settled_at_before), 'overpaid', 1,
      case when wo.status = 'settled' then ${undecidedCentsSql(sql`s.id`, sql`wo.id`)}
        else (select value ->> 'cents' from json_each(${open}) where value ->> 'id' = wo.id) end
    from (select distinct working_order_id from bill_payments where held > 0 and state = 'received') h
    join working_orders wo on wo.id = h.working_order_id
    left join sales s on s.working_order_id = wo.id
    left join bill_reopenings br on br.working_order_id = wo.id and br.closed_at is null
  ), bill_methods as (
    select distinct bp.working_order_id, bp.method, pay.card_last4 as last4
    from bill_payments bp left join payments pay on bp.method = 'card'
      and pay.bill_payment_id = bp.id and pay.state in ('captured','refunded','partially_refunded')
    where bp.state = 'received' and bp.working_order_id in (select working_order_id from shares)
  ), transactions as (
    select wo.id, wo.id as working_order_id, null as sale_id, null as refund_id,
      k.kept_at as issued_at, sr.code || '/' || s.invoice_number as invoice_number, k.type, null as customer_name,
      k.kept_by as operator_id, person.display_name as staff_name, k.amount_cents,
      wo.order_number, wo.bill_number, z.name as zone_name, json_array(wo.id) as scope_order_ids,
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

export function findTransactionsRelation(inZones?: OrderZoneCondition, saleIds?: SQL): SQL {
  return sql`${scopeRelation(saleIds)}, tender_methods as (
    select distinct t.sale_id, t.method, case when t.method = 'card' then p.card_last4 else null end as last4
    from tenders t left join payments p on t.method = 'card'
      and p.state in ('captured','refunded','partially_refunded')
      and ((t.bill_payment_id is not null and p.bill_payment_id = t.bill_payment_id)
        or (t.bill_payment_id is null and p.bill_payment_id is null and p.sale_id = t.sale_id))
  ), order_labels as (
    select so.sale_id, wo.id as order_id, wo.order_number, wo.label, p.name as party_name,
      ${tableNames} as table_names
    from scope_orders so join working_orders wo on wo.id = so.order_id
    left join parties p on p.id = wo.party_id left join dining_tables dt on dt.id = wo.delivery_table_id
  ), invoices as (
    select s.id, s.working_order_id, s.issued_at,
      sr.code || '/' || s.invoice_number as invoice_number,
      case when ${receiptCreditSql(sql`s`)} then 'receipt-credit'
        when s.replaces_original = 1 and s.counterparty_tax_id is not null
          then 'full-replacement'
        when s.replaces_original = 1 then 'replacement'
        when s.corrects_sale_id is not null and s.counterparty_tax_id is not null
          then case when ${leavesNothingOwing} then 'full-cancellation' else 'full-correction' end
        when s.corrects_sale_id is not null
          then case when ${leavesNothingOwing} then 'cancellation' else 'correction' end
        when s.counterparty_tax_id is not null then 'full-invoice' else 'sale' end as type,
      (select latest.counterparty_legal_name from sales latest
        where latest.id = ${latestVersionIdSql(sql`s.id`)}) as customer_name, s.operator_id, person.display_name as staff_name,
      s.total as amount_cents, own.order_number, own_zone.name as zone_name,
      (select json_group_array(so.order_id) from
        (select order_id from scope_orders where sale_id = s.id order by order_id) so) as scope_order_ids,
      (select group_concat(o.name, ', ') from
        (select distinct coalesce(nullif(label,''),party_name,table_names) as name
          from order_labels where sale_id = s.id order by name) o) as table_name,
      (select group_concat(o.order_number || ' ' || coalesce(o.label,'') || ' ' || coalesce(o.party_name,'') || ' ' || coalesce(o.table_names,''), ' ')
        from order_labels o where o.sale_id = s.id) as order_search,
      (select json_group_array(json_object('method',m.method,'last4',m.last4)) from
        (select method,last4 from tender_methods
          where sale_id = coalesce(reissue.original_sale_id, s.id) order by method,last4) m) as methods,
      (select group_concat(m.last4,' ') from tender_methods m
        where m.sale_id = coalesce(reissue.original_sale_id, s.id)) as card_search,
      (s.corrects_sale_id is not null or s.counterparty_tax_id is not null
        or s.credits_sale_id is not null
        or exists(select 1 from sale_settlements ss where ss.sale_id = s.id)) as listed
    from sales s join invoice_series sr on sr.id = s.series_id
    left join persons person on person.id = s.operator_id
    left join sale_reissues reissue on reissue.invoice_sale_id = s.id
    left join working_orders own on own.id = coalesce(s.working_order_id,
      (select case when count(*) = 1 then min(so.order_id) end from scope_orders so
        where so.sale_id = s.id))
    left join floor_zones own_zone on own_zone.id = ${VENUE_SERVICE.orderZoneIdSql(sql`own.id`)}
    where ${scopeCondition(inZones)}
      and not exists(select 1 from sale_voids v where v.sale_id = s.id)
      ${saleIds === undefined ? sql`` : sql`and s.id in ${saleIds}`}
  ), refund_rows as (
    select r.*, coalesce(${givenThroughTicket(sql`r`)}, r.sale_id, (
      select i.id from invoices i where i.working_order_id = bp.working_order_id
        and i.type not in ('correction', 'full-correction', 'cancellation', 'full-cancellation')
        order by i.issued_at desc, i.id desc limit 1
    )) as invoice_id, (select p.card_last4 from payments p
      where p.provider = r.provider and p.payment_ref = r.provider_payment_ref) as last4
    from refunds r left join bill_payments bp on bp.id = r.bill_payment_id
    where r.state = 'completed'
  ), transactions as (
    select i.*, i.id as sale_id, null as refund_id from invoices i where i.listed
    union all
    select r.id, i.working_order_id, r.completed_at, i.invoice_number,
      'refund', i.customer_name, r.requested_by, person.display_name,
      -(r.applied_amount + r.tip_amount), i.order_number, i.zone_name, i.scope_order_ids, i.table_name, i.order_search,
      json_array(json_object('method',r.method,'last4',r.last4)),
      r.last4, i.listed, i.id, r.id
    from refund_rows r join invoices i on i.id = r.invoice_id
    left join persons person on person.id = r.requested_by
    where i.listed or r.bill_payment_id is not null
  )`;
}

function filtered(query: TransactionsQuery, dates: DateWindow): SQL {
  const clauses = [sql`r.search_rank is not null`];
  if (dates !== null)
    clauses.push(sql`r.issued_at >= ${dates.startAt} and r.issued_at < ${dates.endAt}`);
  if (query.type === "corrective")
    clauses.push(
      sql`r.type in ('correction', 'full-correction', 'cancellation', 'full-cancellation',
        'replacement', 'full-replacement', 'receipt-credit')`,
    );
  else if (query.type !== undefined && query.type !== "overpaid")
    clauses.push(sql`r.type = ${query.type}`);
  if (query.staffId !== undefined)
    clauses.push(
      query.type === "overpaid"
        ? sql`r.working_order_id in (select working_order_id from shares where kept_by = ${query.staffId})`
        : sql`r.operator_id = ${query.staffId}`,
    );
  return sql.join(clauses, sql` and `);
}

type RawTransaction = {
  id: string;
  sale_id: string | null;
  refund_id: string | null;
  working_order_id: string | null;
  issued_at: string;
  invoice_number: string | null;
  type: TransactionRow["type"];
  table_name: string | null;
  customer_name: string | null;
  operator_id: string | null;
  staff_name: string | null;
  amount_cents: string;
  bill_number: number | null;
  order_number: number | null;
  zone_name: string | null;
  amount_match: TransactionRow["amountMatch"];
  scope_order_ids: string;
  methods: string;
};

async function tipHistory(tx: Transaction, ids: string[]) {
  const history = new Map<string, KeptTipShare[]>();
  const shares = await keptTipShares(tx, ids);
  if (!shares.length) return history;
  const people = shares.flatMap((s) => [s.keptBy, ...s.reversals.map((r) => r.refund.requestedBy)]);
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
      refunds: share.reversals.map(({ refund, amount }) => ({
        amount: centsToDecimal(amount),
        method: refund.method,
        by: names.get(refund.requestedBy)!,
        at: refund.completedAt!,
      })),
    });
    history.set(share.id, entries);
  }
  return history;
}

/** Those of `saleIds`, each a receipt or a full invoice and none a corrective, that have a
 * correction and stand at zero. */
async function cancelledIds(tx: Transaction, saleIds: string[]): Promise<Set<string>> {
  if (saleIds.length === 0) return new Set();
  // With no correction the sum is NULL, so a free receipt is not cancelled.
  const { rows } = await tx.execute<{ id: string }>(sql`select s.id from sales s
    where s.id in (select value from json_each(${JSON.stringify(saleIds)}))
      and s.total + (select sum(k.total) from sales k where ${correctivesOf(sql`k`, sql`s.id`)}) = 0`);
  return new Set(rows.map((row) => row.id));
}

export async function readFindTransactions(
  tx: Transaction,
  query: TransactionsQuery,
  inZones?: OrderZoneCondition,
): Promise<TransactionsPage> {
  const clock = await readVenueClock(tx);
  const dates = resolveFindBillDates(clock, query.dates, new Date());
  const amount = amountSearchCents(query.q);
  const amountMatch =
    amount === null
      ? sql`null`
      : sql`case when abs(r.amount_cents) = ${amount.cents} then 'amount'
          ${query.type === "overpaid" ? sql`when r.type = 'tip' and r.amount_cents - coalesce((select amount from reversed where working_order_id=r.working_order_id),0) = ${amount.cents} then 'amount'` : sql``}
          when r.type in ('tip','overpaid') and exists(select 1 from bill_payments bp
            where bp.working_order_id = r.working_order_id and bp.state = 'received'
              and ${receivedBeforeTip(sql`bp`)} + bp.tip = ${amount.cents}) then 'payment'
          when r.refund_id is null and exists(select 1 from tenders t
            where t.sale_id = r.sale_id and t.amount = ${amount.cents}) then 'payment' end`;
  const words =
    query.q === ""
      ? sql`0`
      : sql`waitron_search_rank(${query.q},r.invoice_number,r.customer_name,r.order_search,r.card_search)`;
  // Rank keys are never negative, so -1 puts amount matches first; 1e18 puts them after every word.
  const rank =
    amount === null
      ? sql`m.word_rank`
      : amount.strong
        ? sql`case when m.amount_match is not null then -1 else m.word_rank end`
        : sql`coalesce(m.word_rank, case when m.amount_match is not null then 1e18 end)`;
  const relation =
    query.type === "overpaid"
      ? keptTipRelation(inZones, await openExcess(tx))
      : findTransactionsRelation(inZones);
  const reversed =
    query.type === "overpaid" && amount !== null
      ? sql`, reversed as materialized (
    select bp.working_order_id,sum(f.kept_tip_amount) as amount from refunds f
    left join tenders t on t.id = f.tender_id
    join bill_payments bp on bp.id = coalesce(f.bill_payment_id,t.bill_payment_id)
    where f.state <> 'failed' and f.kept_tip_amount > 0 group by bp.working_order_id
  )`
      : sql``;
  const ranked = sql`${relation}${reversed}, matched as (
    select r.*, ${words} as word_rank, ${amountMatch} as amount_match from transactions r
  ), ranked as materialized (select m.*, ${rank} as search_rank from matched m)`;
  const where = filtered(query, dates);
  const { rows: counts } = await tx.execute<{ total: number }>(
    sql`${ranked} select count(*) as total from ranked r where ${where}`,
  );
  const { rows } = await tx.execute<RawTransaction>(sql`${ranked}
    select r.id,r.sale_id,r.refund_id,r.working_order_id,r.issued_at,r.invoice_number,r.type,r.table_name,r.customer_name,
      r.operator_id,r.staff_name,cast(r.amount_cents as text) as amount_cents,r.order_number,r.zone_name,
      ${query.type === "overpaid" ? sql`r.bill_number` : sql`null`} as bill_number,
      r.amount_match,r.scope_order_ids,r.methods
    from ranked r where ${where} order by r.search_rank, r.issued_at desc, r.id desc
    limit ${50} offset ${query.page * 50}`);
  const history = await tipHistory(
    tx,
    rows.filter((row) => row.type === "tip").map((row) => row.id),
  );
  const cancelled = await cancelledIds(
    tx,
    rows.filter((row) => row.type === "sale" || row.type === "full-invoice").map((row) => row.id),
  );
  return {
    rows: rows.map((row) => ({
      ...(query.type === "overpaid" ? { billNumber: row.bill_number } : {}),
      ...(row.type === "tip" ? { keptTips: history.get(row.id)! } : {}),
      ...(cancelled.has(row.id) ? { cancelled: true as const } : {}),
      transactionId: `${query.type === "overpaid" ? row.type : row.refund_id === null ? "sale" : "refund"}:${row.id}`,
      refundId: row.refund_id,
      saleId: row.sale_id,
      workingOrderId: row.working_order_id,
      orderNumber: row.order_number,
      zoneName: row.zone_name,
      scopeOrderIds: JSON.parse(row.scope_order_ids) as string[],
      issuedAt: row.issued_at,
      ...(row.type === "overpaid"
        ? { businessDay: businessDayAt(clock, new Date(row.issued_at)) }
        : {}),
      invoiceNumber: row.invoice_number,
      type: row.type,
      tableName: row.table_name,
      customerName: row.customer_name,
      methods: JSON.parse(row.methods) as TransactionRow["methods"],
      staff: row.operator_id === null ? null : { id: row.operator_id, name: row.staff_name },
      amount: rawCentsToDecimal(row.amount_cents),
      amountMatch: row.amount_match,
    })),
    total: counts[0]!.total,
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
  const ids = sql`(select value from json_each(${JSON.stringify(saleIds)}))`;
  const { rows } = await tx.execute<{
    id: string;
    table_name: string | null;
    order_number: number | null;
    zone_name: string | null;
    customer_name: string | null;
  }>(sql`${findTransactionsRelation(undefined, ids)}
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
