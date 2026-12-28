import { sql } from "drizzle-orm";
import { receivedBeforeTip, type Transaction } from "@waitron/db";
import { rawCentsToDecimal } from "@waitron/shared";
import { tableNames } from "./receipt-order.js";
import { deductedBySql } from "./closed-bill-money.js";
import { cardSaleMoment, type CardTiming } from "./sale-day.js";
import {
  amountSearchCents,
  idSet,
  saleScopeInZones,
  type FoundSales,
} from "./find-bill-transactions.js";
import type { BillRow, TenderMethod, TransactionsQuery } from "./find-bill-types.js";
import type { OrderZoneCondition } from "./zone-access.js";

type Charge = CardTiming &
  Record<string, unknown> & {
    id: string;
    workingOrderId: string | null;
    saleId: string | null;
    amount: string;
    tip: string;
    total: string | null;
    at: string;
    state: "received" | "pending" | "failed" | "declined";
    method: TenderMethod | "booking_advance";
    last4: string | null;
    staffId: string | null;
    name: string | null;
    outside: number;
    place: string | null;
    orderNumber: number | null;
  };

export async function paymentRows(
  tx: Transaction,
  query: TransactionsQuery,
  inZones: OrderZoneCondition | undefined,
  bills: Map<string, BillRow>,
  near: ((at: string) => boolean) | undefined,
  found?: FoundSales,
  visits?: string[],
) {
  const amount = amountSearchCents(query.q)?.cents;
  const digits = /^\d{4}$/.test(query.q);
  const direct = sql`c.amount = ${amount ?? null} or pay.card_last4 = ${digits ? query.q : null}`;
  if (query.type === "all" && !near && amount === undefined) return [];
  const match =
    !query.q || near
      ? sql`1`
      : query.type === "all"
        ? direct
        : sql`(${direct}
    or c.workingOrderId in ${idSet(visits ?? [])}
    or c.saleId in ${found?.unlessAmount ?? found?.all ?? idSet([])})`;
  // A bill payment keeps its identity when it becomes a tender or gets its own receipt.
  const { rows } = await tx.execute<Charge>(sql`with charges as (
    select b.id,b.working_order_id as workingOrderId, coalesce(t.sale_id,a.advance_sale_id,s.id) as saleId,
      ${receivedBeforeTip(sql`b`)} + b.tip as amount,b.tip,b.method,b.state,
      coalesce(b.received_at,b.created_at) as at,b.requested_by as staffId,b.id as link
    from bill_payments b
    left join tenders t on t.bill_payment_id=b.id
    left join bill_advances a on a.bill_payment_id=b.id
    left join sales s on s.working_order_id=b.working_order_id
    where ${inZones?.(sql`b.working_order_id`) ?? sql`1`}
    union all
    select t.id,s.working_order_id,t.sale_id,t.amount,t.tip_amount,t.method,'received',
      t.settled_at,s.operator_id,null from tenders t join sales s on s.id=t.sale_id
    where t.bill_payment_id is null and t.method <> 'deferred'
      and not exists(select 1 from bill_advances a where a.advance_sale_id=t.sale_id)
  )
  select c.id,c.workingOrderId,c.saleId,c.state,c.method,c.at,c.staffId,u.display_name as name,
    coalesce(${tableNames},nullif(wo.label,''),p.name) as place,wo.order_number as orderNumber,
    cast(c.amount as text) as amount,cast(c.tip as text) as tip,
    cast(s.total + ${deductedBySql(sql`s.id`)} as text) as total,
    pay.card_last4 as last4,pay.provider is 'manual' and c.state='received' as outside,
    pay.provider_checkout_started_at as providerCheckoutStartedAt,pay.resolution_outcome as resolutionOutcome,
    pay.created_at as createdAt,pay.settled_at as settledAt
  from charges c left join sales s on s.id=c.saleId
  left join working_orders wo on wo.id=c.workingOrderId
  left join parties p on p.id=wo.party_id left join dining_tables dt on dt.id=wo.delivery_table_id
  left join persons u on u.id=c.staffId
  left join payments pay on c.method='card' and (pay.bill_payment_id=c.link or
    (c.link is null and pay.bill_payment_id is null and pay.sale_id=c.saleId and pay.state in ('captured','refunded','partially_refunded')))
  where (${match}) and ${inZones ? saleScopeInZones(sql`c.saleId`, inZones) : sql`1`}`);
  const exact = new Set(found?.exact);
  const independent = new Set(visits);
  return rows.flatMap((row) => {
    const issuedAt = cardSaleMoment(row) ?? row.at;
    if (
      (near && !near(issuedAt)) ||
      (query.staffId && query.staffId !== row.staffId) ||
      (query.status === "outside" ? !row.outside : query.status && query.status !== row.state)
    )
      return [];
    const { id, workingOrderId, saleId, state, method, last4, name, staffId } = row;
    const bill = workingOrderId ? bills.get(workingOrderId) : undefined;
    const total = bill?.total ?? (row.total === null ? null : rawCentsToDecimal(row.total));
    const charged = rawCentsToDecimal(row.amount);
    const replacesSale =
      query.type === "all" &&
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
}
