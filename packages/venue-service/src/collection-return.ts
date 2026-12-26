import {
  withRecoverableWrite,
  refunds,
  foldForUniqueness,
  isUniqueViolation,
  type Transaction,
} from "@waitron/db";
import type { ModuleHandoverContribution } from "@waitron/module";
import { AppError, isUuid } from "@waitron/shared";
import { sql } from "drizzle-orm";

type Decline = typeof refunds.$inferSelect &
  Record<"requester" | "authorizer" | "attester" | "label", string | null>;
type Cancellation = { orderId: string; saleId: string; cancelledAt: string; refunds?: Decline[] };
const limit = 100;

function valid(row: unknown): row is Cancellation {
  if (!row || typeof row !== "object") return false;
  const { orderId, saleId, cancelledAt } = row as Partial<Cancellation>;
  return (
    typeof orderId === "string" &&
    isUuid(orderId) &&
    typeof saleId === "string" &&
    isUuid(saleId) &&
    typeof cancelledAt === "string" &&
    Number.isFinite(Date.parse(cancelledAt)) &&
    new Date(cancelledAt).toISOString() === cancelledAt
  );
}

export const VENUE_SERVICE_HANDOVER: ModuleHandoverContribution = {
  returnRecords: {
    async read(tx, source) {
      const rows = tx.all<Cancellation>(sql`
        select c.order_id as orderId,s.id as saleId,c.cancelled_at as cancelledAt
        from collection_schedule c join working_orders o on o.id=c.order_id
        join sales s on s.working_order_id=o.id and s.corrects_sale_id is null
        join sale_settlements st on st.sale_id=s.id
        where c.cancelled_at is not null and o.status='settled' and o.collected_at is null
        order by c.order_id`);
      const batches: Cancellation[][] = [];
      const orders = new Map(rows.map((row) => [row.saleId, row]));
      const declines = await tx
        .select({
          refund: refunds,
          requester: sql<string | null>`(select display_name from persons where id=requested_by)`,
          authorizer: sql<string | null>`(select display_name from persons where id=authorized_by)`,
          attester: sql<string | null>`(select display_name from persons where id=attested_by)`,
          label: sql<string | null>`(select label from devices where id=device_id)`,
        })
        .from(refunds)
        .where(
          sql`node_id=${source} and state='failed' and method='card' and provider='sumup'
        and sale_id in (select value from json_each(${JSON.stringify([...orders.keys()])}))`,
        )
        .orderBy(refunds.id);
      for (const { refund, ...names } of declines) {
        const row = orders.get(refund.saleId!)!;
        if (row.cancelledAt === refund.createdAt)
          (row.refunds ??= []).push({ ...refund, ...names });
      }
      let bytes = 1;
      for (const row of rows) {
        const size = Buffer.byteLength(JSON.stringify(row)) + 1;
        if (!batches.length || batches.at(-1)!.length === limit || bytes + size > 256 * 1024) {
          batches.push([]);
          bytes = 1;
        }
        batches.at(-1)!.push(row);
        bytes += size;
      }
      return batches;
    },
    async receive(tx, source, batch, _now, owner) {
      if (
        owner.others ||
        !Array.isArray(batch) ||
        !batch.length ||
        batch.length > limit ||
        !batch.every(valid)
      )
        throw new AppError("handover.return_refused", { reason: "collection cancellation" });
      if (owner.own.stopCollection)
        for (const row of batch) {
          await owner.own.stopCollection(row);
          if (Array.isArray(row.refunds))
            for (const refund of row.refunds) await restoreDecline(tx, source, row, refund);
        }
      return true;
    },
  },
};

async function restoreDecline(tx: Transaction, source: string, row: Cancellation, r: Decline) {
  const at = row.cancelledAt;
  if (!r || r.nodeId !== source || r.saleId !== row.saleId || r.createdAt !== at) return;
  if (r.state !== "failed" || r.method !== "card" || r.manual !== false || r.provider !== "sumup")
    return;
  if (!r.failedAt || !isUuid(r.id) || !r.tenderId || !isUuid(r.tenderId)) return;
  if (
    !tx.get(sql`select 1 from collection_schedule c join sales s on s.working_order_id=c.order_id
      join tenders t on t.sale_id=s.id join payments p on p.sale_id=s.id
      where c.order_id=${row.orderId} and c.cancelled_at=${row.cancelledAt} and s.id=${row.saleId}
      and t.id=${r.tenderId} and t.method='card' and p.source='customer' and p.provider='sumup'
      and p.payment_ref=${r.providerPaymentRef} and p.bill_payment_id is t.bill_payment_id
      and not exists(select 1 from refunds where id=${r.id})`)
  )
    return;
  await withRecoverableWrite(
    tx,
    async () => {
      for (const [id, name] of [
        [r.requestedBy, r.requester],
        [r.authorizedBy, r.authorizer],
        [r.attestedBy, r.attester],
      ] as const)
        if (id && name)
          tx.run(sql`insert into persons(id,display_name,display_name_folded,status,created_at)
          values(${id},${name},${foldForUniqueness(name)},'suspended',${at}) on conflict(id) do nothing`);
      if (r.deviceId && r.label)
        tx.run(sql`insert into devices(id,label,device_profile_id,token_hash,active,deleted_at,enrolled_at)
        values(${r.deviceId},${r.label},(select id from device_profiles order by id limit 1),'',0,${at},${at})
        on conflict(id) do nothing`);
      await tx.insert(refunds).values(r);
    },
    (error) => {
      // A conflicting submission must not roll back the kitchen stops.
      if (!isUniqueViolation(error)) throw error;
    },
  );
}
