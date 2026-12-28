import { orderAtPlace } from "./find-bill-places.js";
import { sql, type SQL } from "drizzle-orm";
import { receivedBeforeTip, type Transaction } from "@waitron/db";
import { rawCentsToDecimal } from "@waitron/shared";
import { tableNames } from "./receipt-order.js";
import { deductedBySql } from "./closed-bill-money.js";
import {
  MOST_FOUND,
  paidOrIssued,
  amountSearchCents,
  idSet,
  saleScopeInZones,
  saleAtPlace,
  type FoundSales,
} from "./find-bill-transactions.js";
import type { DateWindow, BillRow, TenderMethod, TransactionsQuery } from "./find-bill-types.js";
import type { OrderZoneCondition } from "./zone-access.js";

type Charge = Record<string, unknown> & {
  id: string;
  workingOrderId: string | null;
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
  found?: FoundSales,
  visits?: string[],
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
    or c.workingOrderId in ${idSet(visits ?? [])}
    or c.saleId in ${found?.unlessAmount ?? found?.all ?? idSet([])}
    ${!found ? sql`or waitron_search_rank(${query.q},wo.label,p.name,${tableNames},cast(wo.order_number as text),s.counterparty_legal_name,cast(s.invoice_number as text)) is not null` : sql.empty()})`;
  const at = sql`coalesce(pay.provider_checkout_started_at,
    case when pay.settled_at is not null and pay.resolution_outcome is not null then pay.created_at else pay.settled_at end,c.at)`;
  const limit = !dates;
  const exact = new Set(found?.exact);
  const ordered = sql`${at} desc,c.id desc`;
  const includeExact = limit && query.type === "payments" && exact.size > 0;
  const advances = sql`(select a.advance_sale_id from bill_advances a join bill_payments bp on bp.id=a.bill_payment_id where bp.method <> 'booking_advance')`;
  // A bill payment keeps its identity when it becomes a tender or gets its own receipt.
  const charges = (ids?: SQL) => sql`with charges as (
    select b.id,b.working_order_id as workingOrderId, coalesce(t.sale_id,a.advance_sale_id,s.id) as saleId,
      ${receivedBeforeTip(sql`b`)} + b.tip as amount,b.tip,b.method,b.state,
      coalesce(b.received_at,b.created_at) as at,b.requested_by as staffId,b.id as link
    from bill_payments b
    left join tenders t on t.bill_payment_id=b.id
    left join bill_advances a on a.bill_payment_id=b.id
    left join sales s on s.working_order_id=b.working_order_id
    where ${ids ? sql`b.id in ${ids} and` : sql.empty()} b.method <> 'booking_advance' and ${inZones?.(sql`b.working_order_id`) ?? sql`1`}
    union all
    select t.id,s.working_order_id,t.sale_id,t.amount,t.tip_amount,t.method,'received',
      t.settled_at,s.operator_id,null from tenders t join sales s on s.id=t.sale_id
    where ${ids ? sql`t.id in ${ids} and` : sql.empty()} t.bill_payment_id is null and t.method <> 'deferred'
      and t.sale_id not in ${advances}
  )`;
  const card = sql`left join payments pay on c.method='card' and (pay.bill_payment_id=c.link or
    (c.link is null and pay.bill_payment_id is null and pay.sale_id=c.saleId and pay.state in ('captured','refunded','partially_refunded')))`;
  const dateFilter = dates
    ? sql`and ${at} >= ${dates.startAt} and ${at} < ${dates.endAt}`
    : sql.empty();
  const numeric = amount !== undefined || digits;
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
      ? sql`and pay.provider='manual' and c.state='received'`
      : query.status
        ? sql`and c.state=${query.status}`
        : sql.empty();
  const read = (ids?: SQL) =>
    tx.execute<Charge>(sql`${charges(ids)}
  ${includeExact ? sql`select * from (` : sql.empty()}
  select ${includeExact ? sql`row_number() over (order by ${ordered}) as position,` : sql.empty()} c.id,c.workingOrderId,c.saleId,c.state,c.method,${at} as at,c.staffId,u.display_name as name,
    coalesce(${tableNames},nullif(wo.label,''),p.name) as place,wo.order_number as orderNumber,wo.status='abandoned' and wo.merged_into_bill_id is null as abandoned,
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
  left join working_orders wo on wo.id=c.workingOrderId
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
  let rows: Charge[] = [];
  const scoped = query.zoneId || query.departmentId || inZones;
  let selectAll = Boolean(
    query.staffId ||
    query.status === "outside" ||
    visits?.length ||
    exact.size ||
    (query.q && !near && !numeric),
  );
  if (!batch) rows = (await read()).rows;
  else if (!selectAll) {
    // Use the time shown on the card, even when the answer came on another day.
    const onlyReceived = !query.status || query.status === "received";
    const state = query.status ? sql`and state=${query.status}` : sql.empty();
    const candidates = sql`with cards as (
      select id,id as link,null as saleId,method,coalesce(received_at,created_at) as at,
        ${receivedBeforeTip(sql`b`)} + tip as amount from bill_payments b where method='card' ${state}
      union all select id,null,sale_id,method,settled_at,amount from tenders where ${onlyReceived ? sql`1` : sql`0`} and method='card' and bill_payment_id is null and sale_id not in ${advances}
    )
    select id,settled_at as moment from tenders
      where ${onlyReceived ? sql`1` : sql`0`} and method not in ('deferred','card') and bill_payment_id is null and sale_id not in ${advances}
      ${numeric ? sql`and amount=${amount ?? null}` : sql.empty()}
    union all select id,coalesce(received_at,created_at) from bill_payments b where method not in ('booking_advance','card') ${state}
      ${numeric ? sql`and ${receivedBeforeTip(sql`b`)} + tip=${amount ?? null}` : sql.empty()}
    union all select c.id,${at} from cards c ${card} ${numeric ? sql`where ${direct}` : sql.empty()}`;
    // Check access on the newest candidates first. If too few qualify, search the full history.
    const size = scoped ? MOST_FOUND * 2 : MOST_FOUND + 1;
    const result = await tx.execute<{ id: string }>(
      sql`${candidates} order by moment desc,id desc limit ${size}`,
    );
    if (result.rows.length) rows = (await read(idSet(result.rows.map((row) => row.id)))).rows;
    selectAll = result.rows.length === size && rows.length <= MOST_FOUND;
  }
  if (batch && selectAll) {
    // When a number also matches a visit, keep both ways of finding it before the cut.
    const selected = await tx.execute<{ id: string }>(sql`${charges()}
      ${includeExact ? sql`select id from (` : sql.empty()}
      select c.id,c.saleId ${includeExact ? sql`,row_number() over (order by ${ordered}) as position` : sql.empty()}
      from charges c ${card}
      where (${match}) and ${scope} ${staff} ${statusFilter}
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
