import { collectionDepartments } from "@waitron/venue-service";
import { correctionTargetFor } from "@waitron/core";
import { AppError, decimal, decimalToCents, saleId, type SaleId } from "@waitron/shared";
import { serviceCommands, orderEvents, type Transaction } from "@waitron/db";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { invalid } from "./bill-allocation.js";
import { wouldCancel } from "./corrective-to-zero.js";
import type { GiveBackRequest } from "./give-back-plan.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import type { DeviceRequestConfig, TradingContext } from "./trading-context.js";
import { stopDepartureKitchen } from "./unpaid-departure.js";

type Blocked = "cancelled" | "collected" | "pending";

function refusal(reason: Blocked | "refunded" | "invalid" | null) {
  if (reason === null || reason === "invalid") return invalid("cancelCollectionId");
  return new AppError("management.request_invalid", { field: "cancelCollectionId", reason });
}

export async function checkCollectionCancellation(
  tx: Transaction,
  saleId: SaleId,
  orderId: string,
  request: GiveBackRequest,
  applied: number,
  tip: number,
) {
  if (request.purpose !== "goodwill" || request.cashInstead) throw invalid("cancelCollectionId");

  const eligible = cancellationCandidate(
    tx,
    orderId,
    sql`and s.id = ${saleId} and t.id = ${request.way}`,
  );
  if (!eligible) throw invalid("cancelCollectionId");
  const { reason, tenderId } = eligible;
  if (reason !== null && reason !== "refunded") throw refusal(reason);
  const left = (await readRefundableTenders(tx, saleId)).find((row) => row.tenderId === tenderId);
  if (
    !left ||
    decimalToCents(decimal(left.appliedRemaining)) !== applied ||
    decimalToCents(decimal(left.tipRemaining)) !== tip ||
    // A refund made in SumUp's own app takes the money but leaves the receipt uncorrected.
    !(await wouldCancel(tx, saleId, applied))
  )
    throw refusal(reason);
}

/** Cancels a collection whose payment and receipt have both already gone back to zero. */
export async function cancelRefundedCollection(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  orderId: string,
  personId: string,
  now: Date,
) {
  const order = tx.get<{ saleId: SaleId; reason: Blocked | null }>(
    sql`select s.id as saleId, case ${blockedCases} end as reason
      from collection_schedule c
      join working_orders o on o.id = c.order_id
      join sales s on s.working_order_id = o.id
      where c.order_id = ${orderId} and o.status = 'settled'`,
  );
  if (!order) throw invalid("cancelCollectionId");
  const { saleId, reason } = order;
  if (reason === "cancelled") return;
  if (reason === "collected")
    throw new AppError("working_order.already_collected", { workingOrderId: orderId });
  if (
    reason !== null ||
    (await readRefundableTenders(tx, saleId)).length > 0 ||
    !(await wouldCancel(tx, saleId, 0))
  )
    throw refusal(reason);
  await stopCollection(tx, cfg, orderId, personId, now);
}

export async function stopCollection(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  orderId: string,
  personId: string,
  now: Date,
) {
  tx.run(
    sql`update collection_schedule set cancelled_at=${now.toISOString()} where order_id=${orderId}`,
  );
  await stopDepartureKitchen(tx, cfg, [orderId], personId, true);
}

/** The order a guest may still cancel, with what is `left` to give back in cents, or null. Must
 * refuse whatever the trigger `sales_customer_correction_insert` would, except VAT by rate, which
 * the correction's own split settles: a correction refused after the money went back leaves the
 * receipt uncorrected. */
export async function guestCancellationCandidate(tx: Transaction, orderId: string, now: Date) {
  const candidate = cancellationCandidate(
    tx,
    orderId,
    sql`
    and c.prepare_at > ${now.toISOString()} and c.released_at is null
    and s.source = 'customer' and s.corrects_sale_id is null
    and s.counterparty_tax_id is null and s.total > 0 and p.amount = s.total
    and t.amount = s.total and t.tip_amount = 0
    and exists (select 1 from sale_settlements st where st.sale_id = s.id)
    and exists (select 1 from bill_payments b where b.id = t.bill_payment_id
      and b.working_order_id = o.id and b.source = 'customer' and b.method = 'card'
      and b.state = 'received' and b.applied = s.total)
    and not exists (select 1 from sale_voids v where v.sale_id = s.id)
    and not exists (select 1 from sales other where other.credits_sale_id = s.id)
  `,
  );
  if (!candidate || (candidate.reason !== null && candidate.reason !== "refunded")) return null;
  const receipt = saleId(candidate.saleId);
  if ((await correctionTargetFor(tx, receipt)) !== receipt) return null;
  const tender = (await readRefundableTenders(tx, receipt)).find(
    (row) => row.tenderId === candidate.tenderId,
  );
  const left = tender ? decimalToCents(decimal(tender.appliedRemaining)) : 0;
  if (candidate.refunded + left !== candidate.total || !(await wouldCancel(tx, receipt, left)))
    return null;
  return { ...candidate, left };
}

export async function changeBasket(
  tx: Transaction,
  orderId: string,
  candidate: { left: number; total: number },
) {
  if (candidate.left !== candidate.total || (await collectionDepartments(tx)).length > 1)
    return null;
  const [removed] = await tx
    .select({ kind: orderEvents.kind })
    .from(orderEvents)
    .where(and(eq(orderEvents.fromOrderId, orderId), eq(orderEvents.kind, "dish.cancelled")))
    .limit(1);
  if (removed) return null;
  const [saved] = await tx
    .select({ result: serviceCommands.result })
    .from(serviceCommands)
    .where(
      and(
        eq(serviceCommands.scopeKind, "bill"),
        eq(serviceCommands.scopeId, orderId),
        eq(serviceCommands.submissionId, "collection:basket"),
      ),
    );
  return saved?.result.value;
}

/** What stops any cancellation, for a query naming the schedule `c`, its order `o` and its sale `s`. */
const blockedCases = sql`
      when c.cancelled_at is not null then 'cancelled'
      when o.collected_at is not null then 'collected'
      when exists (select 1 from refunds r join tenders paid on paid.id = r.tender_id
        where paid.sale_id = s.id and r.state = 'pending') then 'pending'
      when exists (select 1 from invoice_corrections i
        where i.original_sale_id = s.id and i.state = 'open') then 'pending'
      when exists (select 1 from payments late where late.working_order_id = o.id
        and late.reconcile_remediated_at is not null and late.state <> 'refunded'
        and not exists (select 1 from payment_refunds f where f.payment_id = late.id and f.state = 'failed')) then 'pending'`;

function cancellationCandidate(tx: Transaction, orderId: string, conditions: SQL) {
  return tx.get<{
    saleId: string;
    tenderId: string;
    total: number;
    refunded: number;
    prepareAt: string;
    departmentId: string;
    reason: Blocked | "refunded" | "invalid" | null;
  }>(sql`
    select o.department_id as departmentId, s.id as saleId, t.id as tenderId, s.total, c.prepare_at as prepareAt,
      (select coalesce(sum(applied_amount), 0) from refunds
        where sale_id = s.id and state = 'completed') as refunded,
      case ${blockedCases}
      when p.state in ('partially_refunded', 'refunded')
        or exists (select 1 from refunds r where r.tender_id = t.id and r.state = 'completed') then 'refunded'
      when p.state <> 'captured' then 'invalid'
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

export async function stopReturnedCollection(
  tx: Transaction,
  cfg: TradingContext,
  { orderId, saleId, cancelledAt }: { orderId: string; saleId: string; cancelledAt: string },
) {
  const stopped = tx.get(sql`update collection_schedule set cancelled_at=${cancelledAt}
    where order_id=${orderId} and cancelled_at is null and exists (
    select 1 from working_orders o join sales s on s.working_order_id=o.id
    join sale_settlements st on st.sale_id=s.id
    where o.id=${orderId} and o.status in ('settled','open') and o.collected_at is null
    and s.id=${saleId} and s.corrects_sale_id is null
    ) returning order_id`);
  if (stopped) await stopDepartureKitchen(tx, cfg, [orderId], undefined, true);
}
