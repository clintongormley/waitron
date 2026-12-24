import { hasCorrective } from "./cancel-credit.js";
import { AppError } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import { sql, type SQL } from "drizzle-orm";
import { invalid } from "./bill-allocation.js";
import type { GiveBackRequest } from "./give-back-plan.js";

export async function checkCollectionCancellation(
  tx: Transaction,
  saleId: string,
  orderId: string,
  request: GiveBackRequest,
  applied: number,
  tip: number,
) {
  if (request.purpose !== "goodwill" || request.cashInstead) throw invalid("cancelCollectionId");

  const eligible = await cancellationCandidate(
    tx,
    orderId,
    sql`and s.id = ${saleId} and t.id = ${request.way}`,
    sql`${applied + tip}`,
    sql`${tip}`,
  );
  if (!eligible || eligible.reason === "invalid") throw invalid("cancelCollectionId");
  if (eligible.reason)
    throw new AppError("management.request_invalid", {
      field: "cancelCollectionId",
      reason: eligible.reason,
    });
}

export async function guestCancellationCandidate(tx: Transaction, orderId: string, now: Date) {
  const candidate = await cancellationCandidate(
    tx,
    orderId,
    sql`
    and c.prepare_at > ${now.toISOString()} and c.released_at is null
    and s.source = 'customer' and s.corrects_sale_id is null
    and s.counterparty_tax_id is null and s.total > 0 and p.amount = s.total
    and exists (select 1 from sale_settlements st where st.sale_id = s.id)
    and exists (select 1 from bill_payments b where b.id = t.bill_payment_id
      and b.working_order_id = o.id and b.source = 'customer' and b.method = 'card'
      and b.state = 'received' and b.applied = s.total)
    and not exists (select 1 from sale_voids v where v.sale_id = s.id)
    and not exists (select 1 from sales other where other.credits_sale_id = s.id)
    and not exists (select 1 from invoice_corrections i where i.original_sale_id = s.id and i.state = 'open')
  `,
    sql`s.total`,
    sql`0`,
  );
  if (candidate?.reason !== null || (await hasCorrective(tx, { id: candidate.saleId })))
    return null;
  return candidate;
}

function cancellationCandidate(
  tx: Transaction,
  orderId: string,
  conditions: SQL,
  amount: SQL,
  tip: SQL,
) {
  return tx.get<{
    saleId: string;
    tenderId: string;
    total: number;
    prepareAt: string;
    reason: "cancelled" | "collected" | "pending" | "refunded" | "invalid" | null;
  }>(sql`
    select s.id as saleId, t.id as tenderId, s.total, c.prepare_at as prepareAt, case
      when c.cancelled_at is not null then 'cancelled'
      when o.collected_at is not null then 'collected'
      when p.state in ('partially_refunded', 'refunded')
        or exists (select 1 from refunds r where r.tender_id = t.id and r.state = 'completed') then 'refunded'
      when exists (select 1 from refunds r where r.tender_id = t.id and r.state <> 'failed') then 'pending'
      when exists (select 1 from payments late where late.working_order_id = o.id
        and late.reconcile_remediated_at is not null and late.state <> 'refunded'
        and not exists (select 1 from payment_refunds f where f.payment_id = late.id and f.state = 'failed')) then 'pending'
      when p.state <> 'captured' or t.amount <> ${amount} or t.tip_amount <> ${tip} then 'invalid'
    end as reason
    from collection_schedule c
    join working_orders o on o.id = c.order_id
    join sales s on s.working_order_id = o.id
    join tenders t on t.sale_id = s.id
    join payments p on p.bill_payment_id = t.bill_payment_id and p.sale_id = s.id
    where c.order_id = ${orderId}
      and o.status = 'settled'
      ${conditions}
      and t.method = 'card'
      and p.provider = 'sumup' and p.source = 'customer'
      and not exists (select 1 from tenders other where other.sale_id = s.id and other.id <> t.id)
  `);
}
