import type { ModuleHandoverContribution } from "@waitron/module";
import { AppError, isUuid } from "@waitron/shared";
import { sql } from "drizzle-orm";

type Cancellation = { orderId: string; saleId: string; cancelledAt: string };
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
    async read(tx) {
      const rows = tx.all<Cancellation>(sql`
        select c.order_id as orderId,s.id as saleId,c.cancelled_at as cancelledAt
        from collection_schedule c join working_orders o on o.id=c.order_id
        join sales s on s.working_order_id=o.id and s.corrects_sale_id is null
        join sale_settlements st on st.sale_id=s.id
        where c.cancelled_at is not null and o.status='settled' and o.collected_at is null
        order by c.order_id`);
      const batches: Cancellation[][] = [];
      for (let i = 0; i < rows.length; i += limit) batches.push(rows.slice(i, i + limit));
      return batches;
    },
    async receive(_tx, _source, batch, _now, owner) {
      if (
        owner.others ||
        !Array.isArray(batch) ||
        !batch.length ||
        batch.length > limit ||
        !batch.every(valid)
      )
        throw new AppError("handover.return_refused", { reason: "collection cancellation" });
      for (const row of batch) await owner.own.stopCollection?.(row);
      return true;
    },
  },
};
