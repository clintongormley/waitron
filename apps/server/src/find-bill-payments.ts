import { orderAtPlace } from "./find-bill-places.js";
import { sql, type SQL } from "drizzle-orm";
import { receivedBeforeTip, tipUsedSql, type Transaction } from "@waitron/db";
import { rawCentsToDecimal } from "@waitron/shared";
import { tableNames } from "./receipt-order.js";
import { deductedBySql } from "./closed-bill-money.js";
import {
  MOST_FOUND,
  paidOrIssued,
  amountSearchCents,
  idSet,
  eligibleSale,
  saleScopeInZones,
  saleAtPlace,
} from "./find-bill-transactions.js";
import type { FoundSales, NamedTable } from "./find-bill-word-search.js";
import type { DateWindow, BillRow, TenderMethod, TransactionsQuery } from "./find-bill-types.js";
import type { OrderZoneCondition } from "./zone-access.js";

type Charge = Record<string, unknown> & {
  id: string;
  workingOrderId: string | null;
  /** The order it is on: its own, or the bill a booking's payment was taken off. */
  billId: string | null;
  saleId: string | null;
  amount: string;
  tip: string;
  total: string | null;
  wholeAt: string | null;
  at: string;
  state: "received" | "pending" | "failed" | "declined";
  method: TenderMethod;
  last4: string | null;
  staffId: string | null;
  name: string | null;
  place: string | null;
  orderNumber: number | null;
  abandoned: number | null;
};

export async function paymentRows(
  tx: Transaction,
  query: TransactionsQuery,
  inZones: OrderZoneCondition | undefined,
  bills: Map<string, BillRow>,
  dates: DateWindow,
  near: ((at: string) => boolean) | undefined,
  found: FoundSales | undefined,
  visits: string[],
  exactSales: readonly string[],
  named: NamedTable | undefined,
) {
  const amount = amountSearchCents(query.q)?.cents;
  const digits = /^\d{4}$/.test(query.q);
  const direct = sql`c.amount = ${amount ?? null} or pay.card_last4 = ${digits ? query.q : null}`;
  if (query.type === "all" && !near && !digits && amount === undefined)
    return { payments: [], limited: false };
  const match =
    !query.q || near
      ? sql`1`
      : query.type === "all"
        ? direct
        : sql`(${direct}
    or c.workingOrderId in ${idSet(visits)}
    or c.saleId in ${found?.unlessAmount ?? found?.all ?? idSet([])}
    ${!found ? sql`or c.saleId in ${idSet(exactSales)} or waitron_search_rank(${query.q},wo.label,p.name,${tableNames},cast(wo.order_number as text),s.counterparty_legal_name,cast(s.invoice_number as text)) is not null` : sql.empty()})`;
  const at = sql`coalesce(pay.provider_checkout_started_at,
    case when pay.settled_at is not null and pay.resolution_outcome is not null then pay.created_at else pay.settled_at end,c.at)`;
  const limit = !dates;
  const exact = new Set(exactSales);
  const ordered = sql`${
    named
      ? sql`c.billId is not null and c.billId in ${idSet([...named.orders])} desc,`
      : sql.empty()
  } ${at} desc,c.id desc`;
  const includeExact = limit && query.type === "payments" && exact.size > 0;
  const advances = sql`(select a.advance_sale_id from bill_advances a join bill_payments bp on bp.id=a.bill_payment_id where bp.method <> 'booking_advance')`;
  // A bill payment keeps its identity when it becomes a tender or gets its own receipt.
  const charges = (ids?: SQL) => sql`with charges as (
    select b.id,b.working_order_id as workingOrderId, candidate.id as saleId,
      ${receivedBeforeTip(sql`b`)} + b.tip as amount,b.tip,b.method,b.state,
      coalesce(b.received_at,b.created_at) as at,b.requested_by as staffId,b.id as link,
      b.working_order_id as billId
    from bill_payments b
    left join tenders t on t.bill_payment_id=b.id
    left join bill_advances a on a.bill_payment_id=b.id
    left join sales candidate on candidate.id=coalesce(t.sale_id,a.advance_sale_id,
      (select id from sales where working_order_id=b.working_order_id))
    where ${ids ? sql`b.id in ${ids} and` : sql.empty()} b.method <> 'booking_advance'
      and not ${tipUsedSql(sql`b`)} and ${inZones?.(sql`b.working_order_id`) ?? sql`1`}
      and case when candidate.id is null then ${query.departmentId || query.zoneId ? orderAtPlace(sql`b.working_order_id`, query) : sql`1`}
        else ${eligibleSale(query, inZones, sql`b.working_order_id`)} end
    union all
    select t.id,candidate.working_order_id,t.sale_id,t.amount,t.tip_amount,t.method,'received',
      t.settled_at,candidate.operator_id,null,coalesce(candidate.working_order_id,
        (select bp.working_order_id from bill_advances ba join bill_payments bp on bp.id=ba.bill_payment_id
          where ba.advance_sale_id=t.sale_id))
    from tenders t join sales candidate on candidate.id=t.sale_id
    where ${ids ? sql`t.id in ${ids} and` : sql.empty()} t.bill_payment_id is null and t.method <> 'deferred'
      and t.sale_id not in ${advances} and ${eligibleSale(query, inZones)}
  )`;
  const card = sql`left join payments pay on c.method='card' and (pay.bill_payment_id=c.link or
    (c.link is null and pay.bill_payment_id is null and pay.sale_id=c.saleId and pay.state in ('captured','refunded','partially_refunded')))`;
  const dateFilter = dates
    ? sql`and ${at} >= ${dates.startAt} and ${at} < ${dates.endAt}`
    : sql.empty();
  const batch = limit && (!query.q || near || found || query.type === "all");
  const allowed = inZones ? saleScopeInZones(sql`c.saleId`, inZones) : sql`1`;
  const scope =
    query.departmentId || query.zoneId
      ? sql`${allowed} and case when c.saleId is null then ${orderAtPlace(sql`c.workingOrderId`, query)}
        else ${saleAtPlace(sql`c.saleId`, query)} end`
      : allowed;
  const staff = query.staffId ? sql`and c.staffId=${query.staffId}` : sql.empty();
  const statusFilter =
    query.status === "outside"
      ? sql`and c.state='received' and (pay.provider='manual' or c.saleId in
          (select advance_sale_id from advance_places where printer_id is null))`
      : query.status
        ? sql`and c.state=${query.status}`
        : sql.empty();
  const read = (ids?: SQL) =>
    tx.execute<Charge>(sql`${charges(ids)}
  ${includeExact ? sql`select * from (` : sql.empty()}
  select ${includeExact ? sql`row_number() over (order by ${ordered}) as position,` : sql.empty()} c.id,c.workingOrderId,c.billId,c.saleId,c.state,c.method,${at} as at,c.staffId,u.display_name as name,
    coalesce(${tableNames},nullif(wo.label,''),p.name) as place,wo.order_number as orderNumber,c.workingOrderId is not null and wo.status='abandoned' and wo.merged_into_bill_id is null as abandoned,
    cast(c.amount as text) as amount,cast(c.tip as text) as tip,
    cast(s.total + ${deductedBySql(sql`s.id`)} as text) as total,
    ${
      near && query.type === "all"
        ? sql`case when c.amount-c.tip=s.total + ${deductedBySql(sql`s.id`)}
      ${query.staffId ? sql`and s.operator_id=${query.staffId}` : sql.empty()} then ${paidOrIssued} end`
        : sql`null`
    } as wholeAt,
    pay.card_last4 as last4
  from charges c left join sales s on s.id=c.saleId
  left join working_orders wo on wo.id=c.billId
  left join parties p on p.id=wo.party_id left join dining_tables dt on dt.id=wo.delivery_table_id
  left join persons u on u.id=c.staffId
  ${card}
  where (${match}) and ${scope}
    ${dateFilter}
    ${staff} ${statusFilter}
    ${
      includeExact
        ? sql`) where position <= ${MOST_FOUND + 1} or saleId in ${idSet([...exact])} order by position`
        : limit
          ? sql`order by ${ordered} limit ${MOST_FOUND + 1}`
          : sql.empty()
    }`);
  let rows: Charge[];
  if (!batch) rows = (await read()).rows;
  else {
    // When a number also matches a visit, keep both ways of finding it before the cut.
    const selected = await tx.execute<{ id: string }>(sql`${charges()}
      ${includeExact ? sql`select id from (` : sql.empty()}
      select c.id,c.saleId ${includeExact ? sql`,row_number() over (order by ${ordered}) as position` : sql.empty()}
      from charges c ${card}
      where (${match}) ${staff} ${statusFilter}
      ${includeExact ? sql`) where position <= ${MOST_FOUND + 1} or saleId in ${idSet([...exact])}` : sql`order by ${ordered} limit ${MOST_FOUND + 1}`}`);
    rows = (await read(idSet(selected.rows.map((row) => row.id)))).rows;
  }
  const limited = limit && rows.length > MOST_FOUND;
  if (limited)
    rows.push(
      ...rows
        .splice(MOST_FOUND)
        .filter((row) => includeExact && row.saleId && exact.has(row.saleId)),
    );
  const independent = new Set(visits);
  const payments = rows.flatMap((row) => {
    const issuedAt = row.at;
    if (dates && near && !near(issuedAt)) return [];
    const { id, workingOrderId, saleId, state, method, last4, name, staffId } = row;
    if (
      state === "received" &&
      row.wholeAt &&
      near?.(row.wholeAt) &&
      (!dates || (row.wholeAt >= dates.startAt && row.wholeAt < dates.endAt))
    )
      return [];
    const bill = workingOrderId ? bills.get(workingOrderId) : undefined;
    const total = bill?.total ?? (row.total === null ? null : rawCentsToDecimal(row.total));
    const charged = rawCentsToDecimal(row.amount);
    const replacesSale =
      query.type === "all" &&
      state === "received" &&
      !near &&
      saleId &&
      !exact.has(saleId) &&
      !independent.has(workingOrderId ?? saleId)
        ? saleId
        : undefined;
    return [
      {
        transactionId: "payment:" + id,
        issuedAt,
        exact: query.type === "payments" && saleId !== null && exact.has(saleId),
        replacesSale,
        ...(named?.orders.has(row.billId) && { atTable: true }),
        payment: {
          id,
          workingOrderId,
          place: row.place,
          orderNumber: row.orderNumber,
          ...(row.abandoned ? { abandoned: true } : {}),
          bill: bill?.orderStatus === "settled" ? undefined : bill,
          saleId,
          state,
          method,
          last4,
          staffId,
          name,
          amount: charged,
          tip: rawCentsToDecimal(row.tip),
          total,
        },
      },
    ];
  });
  return { payments, limited };
}
