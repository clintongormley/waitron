import { AppError } from "@waitron/shared";
import type { Transaction } from "@waitron/db";
import { sql } from "drizzle-orm";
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

  const eligible = await tx.get<{
    reason: "cancelled" | "collected" | "pending" | "refunded" | "invalid" | null;
  }>(sql`
    select case
      when c.cancelled_at is not null then 'cancelled'
      when o.collected_at is not null then 'collected'
      when p.state in ('partially_refunded', 'refunded')
        or exists (select 1 from refunds r where r.tender_id = t.id and r.state = 'completed') then 'refunded'
      when exists (select 1 from refunds r where r.tender_id = t.id and r.state <> 'failed') then 'pending'
      when exists (select 1 from payments late where late.working_order_id = o.id
        and late.reconcile_remediated_at is not null and late.state <> 'refunded'
        and not exists (select 1 from payment_refunds f where f.payment_id = late.id and f.state = 'failed')) then 'pending'
      when p.state <> 'captured' or t.amount <> ${applied + tip} or t.tip_amount <> ${tip} then 'invalid'
    end as reason
    from collection_schedule c
    join working_orders o on o.id = c.order_id
    join sales s on s.working_order_id = o.id
    join tenders t on t.sale_id = s.id
    join payments p on p.bill_payment_id = t.bill_payment_id and p.sale_id = s.id
    where c.order_id = ${orderId}
      and o.status = 'settled' and s.id = ${saleId}
      and t.id = ${request.way} and t.method = 'card'
      and p.provider = 'sumup' and p.source = 'customer'
      and not exists (select 1 from tenders other where other.sale_id = s.id and other.id <> t.id)
  `);
  if (!eligible || eligible.reason === "invalid") throw invalid("cancelCollectionId");
  if (eligible.reason)
    throw new AppError("management.request_invalid", {
      field: "cancelCollectionId",
      reason: eligible.reason,
    });
}
